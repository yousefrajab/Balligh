/**
 * Who does the work: the responsible organization's team verifies, closes, replies and adds notes; a
 * system admin sees everything but acts on nothing (oversight). And: a verified report is on the public
 * map at once, and notification links open where the person uses the site, never on localhost.
 */
import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.ts';
import { prisma } from '../src/db.ts';
import { clearCache } from '../src/lib/cache.ts';
import { outbox } from '../src/lib/mailer.ts';
import { DEFAULT_SETTINGS } from '../src/services/settings.ts';
import { loginAs, photoWithGps } from './helpers.ts';

const app = createApp();
let reportId = 0;
let reference = '';
let admin = '', reviewer = '', citizen = '';

beforeAll(async () => {
  [admin, reviewer, citizen] = await Promise.all(['admin', 'reviewer', 'citizen'].map((u) => loginAs(app, `${u}@balligh.test`)));
  // In Gaza City: the demo municipality's area.
  const res = await request(app).post('/api/v1/reports').set('Cookie', citizen)
    .field('description', 'حاوية نفايات مكسورة والقمامة على الأرض قرب المدرسة').field('latitude', 31.515).field('longitude', 34.455)
    .attach('images', await photoWithGps(7), { filename: 'p.jpg', contentType: 'image/jpeg' });
  reportId = res.body.report.id;
  reference = res.body.report.reference;
});

describe('the admin oversees; the team acts', () => {
  it('the admin opens the report read-only', async () => {
    const res = await request(app).get(`/api/v1/review/reports/${reportId}`).set('Cookie', admin);
    expect(res.status).toBe(200);
    expect(res.body.canAct).toBe(false);
    expect(res.body.allowedTransitions).toEqual([]);
  });

  it('the admin cannot verify, note, reclassify or reply', async () => {
    const tries = [
      request(app).post(`/api/v1/review/reports/${reportId}/status`).set('Cookie', admin).send({ status: 'VERIFIED' }),
      request(app).post(`/api/v1/review/reports/${reportId}/notes`).set('Cookie', admin).send({ body: 'ملاحظة' }),
      request(app).patch(`/api/v1/review/reports/${reportId}`).set('Cookie', admin).send({ severity: 'HIGH' }),
      request(app).post(`/api/v1/conversations/${reportId}/messages`).set('Cookie', admin).send({ body: 'مرحباً' }),
    ];
    for (const res of await Promise.all(tries)) {
      expect(res.status).toBe(403);
      expect(res.body.error).toBe('review.adminOversight');
    }
    // ...but reads the conversation, without clearing the team's unread count.
    expect((await request(app).get(`/api/v1/conversations/${reportId}`).set('Cookie', admin)).status).toBe(200);
  });

  it("the municipality's reviewer can, and the verified report is on the public map at once", async () => {
    const me = await request(app).get(`/api/v1/review/reports/${reportId}`).set('Cookie', reviewer);
    expect(me.body.canAct).toBe(true);
    expect(me.body.allowedTransitions).toContain('VERIFIED');
    expect((await request(app).post(`/api/v1/review/reports/${reportId}/status`).set('Cookie', reviewer).send({ status: 'VERIFIED' })).status).toBe(200);
    expect(DEFAULT_SETTINGS['privacy.publicDelayMinutes']).toBe(0);
    clearCache('public:');
    const map = await request(app).get('/api/v1/public/reports');
    expect(map.body.reports.map((r: { reference: string }) => r.reference)).toContain(reference);
  });
});

describe('notification links open where the person uses the site', () => {
  it('localhost is never remembered; the phone address is, and the email link uses it', async () => {
    const citizenUser = await prisma.user.findUniqueOrThrow({ where: { email: 'citizen@balligh.test' } });
    await request(app).get('/api/v1/auth/me').set('Cookie', citizen).set('Referer', 'http://localhost:5173/app');
    expect((await prisma.user.findUniqueOrThrow({ where: { id: citizenUser.id } })).linkOrigin).toBeNull();

    await request(app).get('/api/v1/auth/me').set('Cookie', citizen).set('Referer', 'https://192.168.1.20:5174/app/reports');
    await new Promise((r) => setTimeout(r, 50)); // saved in the background
    expect((await prisma.user.findUniqueOrThrow({ where: { id: citizenUser.id } })).linkOrigin).toBe('https://192.168.1.20:5174');

    // An untrusted page cannot plant its address.
    await request(app).get('/api/v1/auth/me').set('Cookie', citizen).set('Referer', 'https://evil.example/x');
    await new Promise((r) => setTimeout(r, 50));
    expect((await prisma.user.findUniqueOrThrow({ where: { id: citizenUser.id } })).linkOrigin).toBe('https://192.168.1.20:5174');

    const before = outbox.length;
    await request(app).post(`/api/v1/review/reports/${reportId}/status`).set('Cookie', reviewer).send({ status: 'IN_PROGRESS' });
    const mail = outbox.slice(before).find((m) => m.to === 'citizen@balligh.test')!;
    expect(mail.composed?.link ?? mail.link).toBe(`https://192.168.1.20:5174/app/reports/${reportId}`);
  });
});

describe('re-analysing with the same answer is not news', () => {
  it('neither the reporter nor the team is told again', async () => {
    const count = (type: string) => prisma.notification.count({ where: { type, data: { path: '$.reportId', equals: reportId } } });
    const [mine, urgent] = [await count('report.analysisDone'), await count('report.urgentInArea')];
    expect((await request(app).post(`/api/v1/reports/${reportId}/reanalyze`).set('Cookie', citizen)).status).toBe(202);
    expect(await count('report.analysisDone')).toBe(mine);
    expect(await count('report.urgentInArea')).toBe(urgent);
  });
});

describe("the reporter's stages", () => {
  it('each status belongs to exactly one stage, and ?stage= lists exactly its reports', async () => {
    const { REPORT_STAGES, REPORT_STATUSES } = await import('@balligh/shared');
    const all = Object.values(REPORT_STAGES).flat();
    expect([...all].sort()).toEqual([...REPORT_STATUSES].sort()); // no status missing, none twice
    // The report of this file was closed above? It is IN_PROGRESS here: "being handled".
    const working = await request(app).get('/api/v1/reports/mine?stage=working').set('Cookie', citizen);
    const resolved = await request(app).get('/api/v1/reports/mine?stage=resolved').set('Cookie', citizen);
    const ids = (r: request.Response) => r.body.reports.map((x: { id: number }) => x.id);
    expect(ids(working)).toContain(reportId);
    expect(ids(resolved)).not.toContain(reportId);
    expect((await request(app).get('/api/v1/reports/mine?stage=nonsense').set('Cookie', citizen)).status).toBe(422);
  });
});
