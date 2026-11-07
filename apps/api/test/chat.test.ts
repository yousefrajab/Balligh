import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.ts';
import { prisma } from '../src/db.ts';
import { findPersonalData } from '../src/services/privacy.ts';
import { loginAs, photoWithGps } from './helpers.ts';

const app = createApp();
let citizen = '';
let reviewer = '';
let orgAdmin = '';
let admin = '';
let reportId = 0;      // in Bureij: the demo municipality's area
let mawasiId = 0;      // in Mawasi: the other organization's area

async function submit(lat: number, lng: number, description: string, seed: number) {
  const res = await request(app).post('/api/v1/reports').set('Cookie', citizen)
    .field('description', description).field('latitude', lat).field('longitude', lng)
    .attach('images', await photoWithGps(seed), { filename: 'p.jpg', contentType: 'image/jpeg' });
  return res.body.report.id as number;
}

beforeAll(async () => {
  citizen = await loginAs(app, 'citizen@balligh.test');
  reviewer = await loginAs(app, 'reviewer@balligh.test');
  orgAdmin = await loginAs(app, 'org@balligh.test');
  admin = await loginAs(app, 'admin@balligh.test');
  reportId = await submit(31.45, 34.41, 'نفايات متراكمة قرب مدخل المخيم', 1);
  mawasiId = await submit(31.35, 34.26, 'تجمع مياه بين الخيام', 2);
});

describe('privacy check', () => {
  it('finds phone numbers (including Arabic digits), e-mails and ID numbers', () => {
    expect(findPersonalData('اتصل بي على 0599 123 456')).toEqual([{ type: 'phone', text: '0599 123 456' }]);
    expect(findPersonalData('رقمي ٠٥٩٢٣٤٥٦٧٨')[0].type).toBe('phone');
    expect(findPersonalData('بريدي a.b@example.org')).toEqual([{ type: 'email', text: 'a.b@example.org' }]);
    expect(findPersonalData('هويتي 401234567')[0].type).toBe('idNumber');
    expect(findPersonalData('البلاغ BL-2026-000012 منذ 3 أيام')).toEqual([]);
    expect(findPersonalData('لاحظتها يوم 2026-11-07 وأيضاً 7/11/2026')).toEqual([]);
  });
});

describe('conversation', () => {
  it('only the reporter and the responsible team can open it', async () => {
    expect((await request(app).get(`/api/v1/conversations/${reportId}`).set('Cookie', citizen)).body.side).toBe('REPORTER');
    expect((await request(app).get(`/api/v1/conversations/${reportId}`).set('Cookie', reviewer)).body.side).toBe('STAFF');
    // the demo municipality is not responsible for Mawasi
    expect((await request(app).get(`/api/v1/conversations/${mawasiId}`).set('Cookie', reviewer)).status).toBe(404);
    // another citizen cannot read it
    const other = await request(app).post('/api/v1/auth/register').send({ name: 'جار', email: 'neighbour@example.org', password: 'Neighbour1' });
    const neighbour = other.headers['set-cookie'] as unknown as string[];
    expect((await request(app).get(`/api/v1/conversations/${reportId}`).set('Cookie', neighbour[0].split(';')[0])).status).toBe(404);
  });

  it('delivers messages both ways with unread counts and read receipts', async () => {
    const sent = await request(app).post(`/api/v1/conversations/${reportId}/messages`).set('Cookie', citizen).send({ body: 'متى ستُزال النفايات؟ رقمي 0599123456' });
    expect(sent.status).toBe(201);
    expect(sent.body.privacy).toEqual([{ type: 'phone', text: '0599123456' }]); // warned, still delivered

    expect((await request(app).get('/api/v1/conversations/unread-count').set('Cookie', reviewer)).body.staff).toBe(1);
    const staffInbox = await request(app).get('/api/v1/conversations?as=STAFF').set('Cookie', reviewer);
    expect(staffInbox.body.conversations[0]).toMatchObject({ reportId, unread: true, counterpart: 'مواطن مُبلّغ' });

    await request(app).post(`/api/v1/conversations/${reportId}/read`).set('Cookie', reviewer);
    expect((await request(app).get('/api/v1/conversations/unread-count').set('Cookie', reviewer)).body.staff).toBe(0);
    // the org admin is on the same team: reading by one teammate clears it for the team
    expect((await request(app).get('/api/v1/conversations/unread-count').set('Cookie', orgAdmin)).body.staff).toBe(0);

    await request(app).post(`/api/v1/conversations/${reportId}/messages`).set('Cookie', reviewer).send({ body: 'شكراً لك، الفريق في طريقه.', aiAssisted: true });
    const mine = await request(app).get(`/api/v1/conversations/${reportId}`).set('Cookie', citizen);
    expect(mine.body.team).toBe('بلدية تجريبية');
    expect(mine.body.messages.map((m: { side: string }) => m.side)).toEqual(['REPORTER', 'STAFF']);
    // reporters see the staff member's first name only, and never the AI flag
    expect(mine.body.messages[1]).toMatchObject({ sender: 'المراجع', mine: false });
    expect(mine.body.messages[1].aiAssisted).toBeUndefined();
    expect(mine.body.otherReadAt).not.toBeNull();
    expect((await request(app).get('/api/v1/conversations/unread-count').set('Cookie', citizen)).body.reporter).toBe(1);
    expect(await prisma.notification.count({ where: { type: 'chat.message' } })).toBe(1);

    const staffView = await request(app).get(`/api/v1/conversations/${reportId}`).set('Cookie', orgAdmin);
    expect(staffView.body.messages[1]).toMatchObject({ aiAssisted: true, sender: 'المراجع' });
  });

  it('status changes appear in the thread once a conversation exists', async () => {
    await request(app).post(`/api/v1/review/reports/${reportId}/status`).set('Cookie', reviewer).send({ status: 'VERIFIED' });
    const thread = await request(app).get(`/api/v1/conversations/${reportId}`).set('Cookie', citizen);
    expect(thread.body.messages.at(-1)).toMatchObject({ side: 'SYSTEM', body: 'تغيّرت حالة البلاغ إلى «موثّق».', sender: null });
    // no conversation yet → no system message
    await request(app).post(`/api/v1/review/reports/${mawasiId}/status`).set('Cookie', admin).send({ status: 'UNDER_REVIEW' });
    expect(await prisma.reportMessage.count({ where: { reportId: mawasiId } })).toBe(0);
  });

  it('reports outside every area are handled by system admins', async () => {
    const id = await submit(31.30, 34.50, 'حفرة كبيرة في الطريق الزراعي', 3);
    await request(app).post(`/api/v1/conversations/${id}/messages`).set('Cookie', citizen).send({ body: 'هل وصل البلاغ؟' });
    expect((await request(app).get('/api/v1/conversations/unread-count').set('Cookie', admin)).body.staff).toBe(1);
  });
});

describe('AI help for the team', () => {
  it('drafts a reply and a summary for staff only (offline mock in tests)', async () => {
    const draft = await request(app).post(`/api/v1/conversations/${reportId}/suggest-reply`).set('Cookie', reviewer);
    expect(draft.body.model).toBe('mock');
    expect(draft.body.reply).toContain('BL-2026');
    expect(draft.body.reply).toContain('لا يمكننا تحديد موعد'); // the reporter asked "when"
    const summary = await request(app).post(`/api/v1/conversations/${reportId}/summary`).set('Cookie', orgAdmin);
    expect(summary.body.summary).toContain('رسالة');
    expect((await request(app).post(`/api/v1/conversations/${reportId}/suggest-reply`).set('Cookie', citizen)).status).toBe(403);
    expect(await prisma.auditLog.count({ where: { action: 'chat.aiSuggest' } })).toBe(1);
  });
});
