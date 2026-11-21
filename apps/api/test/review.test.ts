import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.ts';
import { prisma } from '../src/db.ts';
import { loginAs, photoWithGps } from './helpers.ts';

const app = createApp();
let citizen = '';
let reviewer = '';
let admin = '';
const ids = { bureij: 0, khanYounis: 0, nowhere: 0 };

async function submit(lat: number, lng: number, description: string) {
  const res = await request(app).post('/api/v1/reports').set('Cookie', citizen)
    .field('description', description).field('latitude', lat).field('longitude', lng)
    .attach('images', await photoWithGps(Math.round(lat * 1000)), { filename: 'p.jpg', contentType: 'image/jpeg' });
  expect(res.status).toBe(201);
  return res.body.report.id as number;
}

beforeAll(async () => {
  citizen = await loginAs(app, 'citizen@balligh.test');
  reviewer = await loginAs(app, 'reviewer@balligh.test');
  admin = await loginAs(app, 'admin@balligh.test');
  ids.bureij = await submit(31.45, 34.41, 'نفايات متراكمة عند مدخل مخيم البريج منذ أيام');          // demo municipality
  ids.khanYounis = await submit(31.35, 34.26, 'تجمع مياه أمطار كبير بين الخيام في المواصي');      // other organization
  ids.nowhere = await submit(31.30, 34.50, 'حفرة كبيرة في الطريق الزراعي');                      // no area
});

describe('review access and scope', () => {
  it('is closed to citizens', async () => {
    expect((await request(app).get('/api/v1/review/reports').set('Cookie', citizen)).status).toBe(403);
  });

  it("shows reviewers their organization's areas plus unassigned reports, never another organization's", async () => {
    const res = await request(app).get('/api/v1/review/reports').set('Cookie', reviewer);
    const visible = res.body.reports.map((r: { id: number }) => r.id);
    expect(visible).toContain(ids.bureij);
    expect(visible).toContain(ids.nowhere);
    expect(visible).not.toContain(ids.khanYounis);
    expect((await request(app).get(`/api/v1/review/reports/${ids.khanYounis}`).set('Cookie', reviewer)).status).toBe(404);
  });

  it('shows admins everything', async () => {
    const res = await request(app).get('/api/v1/review/reports?pageSize=50').set('Cookie', admin);
    expect(res.body.total).toBe(3);
  });

  it('sorts the queue by priority and filters it', async () => {
    const res = await request(app).get('/api/v1/review/reports?sort=priority').set('Cookie', admin);
    const scores = res.body.reports.map((r: { priorityScore: number }) => r.priorityScore);
    expect([...scores].sort((a, b) => b - a)).toEqual(scores);
    const waste = await request(app).get('/api/v1/review/reports?category=WASTE').set('Cookie', admin);
    expect(waste.body.reports.every((r: { category: { code: string } }) => r.category.code === 'WASTE')).toBe(true);
  });
});

describe('reviewing a report', () => {
  it('gives the reviewer the full picture: author contact, analyses, nearby, allowed actions', async () => {
    const res = await request(app).get(`/api/v1/review/reports/${ids.bureij}`).set('Cookie', reviewer);
    expect(res.body.author.email).toBe('citizen@balligh.test');
    expect(res.body.analyses).toHaveLength(1);
    expect(res.body.analyses[0]).not.toHaveProperty('rawResponse');
    expect(res.body.allowedTransitions).toEqual(['UNDER_REVIEW', 'VERIFIED', 'REJECTED']);
  });

  it('enforces the status workflow and required reasons', async () => {
    const closeNew = await request(app).post(`/api/v1/review/reports/${ids.bureij}/status`).set('Cookie', reviewer).send({ status: 'CLOSED', reason: 'x' });
    expect(closeNew.status).toBe(409);
    expect(closeNew.body.error).toBe('review.invalidTransition');

    const rejectNoReason = await request(app).post(`/api/v1/review/reports/${ids.nowhere}/status`).set('Cookie', reviewer).send({ status: 'REJECTED' });
    expect(rejectNoReason.body.error).toBe('review.reasonRequired');
  });

  it('verifying publishes the report, records history and audit, and notifies the author', async () => {
    await request(app).post(`/api/v1/review/reports/${ids.bureij}/status`).set('Cookie', reviewer).send({ status: 'UNDER_REVIEW' });
    const res = await request(app).post(`/api/v1/review/reports/${ids.bureij}/status`).set('Cookie', reviewer).send({ status: 'VERIFIED' });
    expect(res.body.report.status).toBe('VERIFIED');

    const row = await prisma.report.findUniqueOrThrow({ where: { id: ids.bureij } });
    expect(row.isPubliclyVisible).toBe(true);
    expect(row.reviewedAt).not.toBeNull();
    const pub = await request(app).get('/api/v1/public/reports');
    expect(pub.body.reports.map((r: { reference: string }) => r.reference)).toContain(row.reference);

    const history = await prisma.reportStatusHistory.findMany({ where: { reportId: ids.bureij }, orderBy: { id: 'asc' } });
    expect(history.map((h) => h.toStatus)).toEqual(['NEW', 'UNDER_REVIEW', 'VERIFIED']);
    expect(await prisma.auditLog.count({ where: { action: 'report.status', entityId: ids.bureij } })).toBe(2);

    // The author sees "a reviewer", not the reviewer's name
    const mine = await request(app).get(`/api/v1/reports/${ids.bureij}`).set('Cookie', citizen);
    expect(mine.body.history.at(-1)).toMatchObject({ toStatus: 'VERIFIED', by: null });
  });

  it('closing needs a reason, keeps the report public, and is the end of the cycle for the team', async () => {
    // A verified report is not closed straight away: the work starts first.
    expect((await request(app).post(`/api/v1/review/reports/${ids.bureij}/status`).set('Cookie', reviewer).send({ status: 'CLOSED', reason: 'نُقلت النفايات' })).status).toBe(409);
    expect((await request(app).post(`/api/v1/review/reports/${ids.bureij}/status`).set('Cookie', reviewer).send({ status: 'IN_PROGRESS' })).status).toBe(200);
    const close = await request(app).post(`/api/v1/review/reports/${ids.bureij}/status`).set('Cookie', reviewer).send({ status: 'CLOSED', reason: 'نُقلت النفايات' });
    expect(close.body.report.status).toBe('CLOSED');
    expect(close.body.report.closeReason).toBe('نُقلت النفايات');
    // The bug a user hit: a "verify" button after closing sent a fixed report back to the start.
    for (const status of ['VERIFIED', 'IN_PROGRESS', 'UNDER_REVIEW', 'NEW']) {
      expect((await request(app).post(`/api/v1/review/reports/${ids.bureij}/status`).set('Cookie', reviewer).send({ status })).status).toBe(409);
    }
    const page = await request(app).get(`/api/v1/review/reports/${ids.bureij}`).set('Cookie', reviewer);
    expect(page.body.allowedTransitions).toEqual([]);
    expect(page.body.report).toMatchObject({ status: 'CLOSED', isPubliclyVisible: true });
  });

  it('rejected reports are hidden from the public', async () => {
    await request(app).post(`/api/v1/review/reports/${ids.nowhere}/status`).set('Cookie', reviewer).send({ status: 'REJECTED', reason: 'الصورة لا تظهر المشكلة' });
    expect((await prisma.report.findUniqueOrThrow({ where: { id: ids.nowhere } })).isPubliclyVisible).toBe(false);
  });

  it('corrects category and severity, and supports a manual priority with a reason', async () => {
    const edit = await request(app).patch(`/api/v1/review/reports/${ids.bureij}`).set('Cookie', reviewer).send({ categoryCode: 'SEWAGE_LEAK', severity: 'CRITICAL' });
    expect(edit.body.report.category.code).toBe('SEWAGE_LEAK');
    expect(edit.body.report.severity).toBe('CRITICAL');
    const auto = edit.body.report.priorityScore;

    const manual = await request(app).patch(`/api/v1/review/reports/${ids.bureij}`).set('Cookie', reviewer).send({ priority: { score: 95, reason: 'قرب مدرسة' } });
    expect(manual.body.report).toMatchObject({ priorityScore: 95, priorityLevel: 'URGENT' });

    const back = await request(app).patch(`/api/v1/review/reports/${ids.bureij}`).set('Cookie', reviewer).send({ priority: null });
    expect(back.body.report.priorityScore).toBe(auto);
  });

  it('keeps internal notes for reviewers only', async () => {
    const add = await request(app).post(`/api/v1/review/reports/${ids.bureij}/notes`).set('Cookie', reviewer).send({ body: 'تواصلت مع لجنة المخيم.' });
    expect(add.status).toBe(201);
    const details = await request(app).get(`/api/v1/review/reports/${ids.bureij}`).set('Cookie', admin);
    expect(details.body.notes[0]).toMatchObject({ body: 'تواصلت مع لجنة المخيم.', by: 'المراجع', mine: false });
    // the author's view has no notes at all
    const mine = await request(app).get(`/api/v1/reports/${ids.bureij}`).set('Cookie', citizen);
    expect(JSON.stringify(mine.body)).not.toContain('لجنة المخيم');
    // only the writer can delete a note
    expect((await request(app).delete(`/api/v1/review/notes/${add.body.note.id}`).set('Cookie', admin)).status).toBe(404);
    expect((await request(app).delete(`/api/v1/review/notes/${add.body.note.id}`).set('Cookie', reviewer)).status).toBe(204);
  });

  it('reports reviewer stats', async () => {
    const res = await request(app).get('/api/v1/review/stats').set('Cookie', reviewer);
    expect(res.body.countsByStatus.CLOSED).toBe(1); // closed stays closed
    expect(res.body.myActionsToday).toBeGreaterThanOrEqual(3);
    expect(res.body.avgHoursToReview).not.toBeNull();
    // The whole cycle for the team's dashboard.
    expect(res.body.avgHoursToResolve).not.toBeNull();
    expect(res.body.resolutionRate).toBeGreaterThan(0);
    expect(res.body.myResolved).toBeGreaterThanOrEqual(1);
    expect(res.body.trend).toHaveLength(8);
    expect(res.body.trend[0].start).toMatch(/^\d{4}-\d{2}-\d{2}$/); // charts read YYYY-MM-DD
    expect(res.body.trend.reduce((n: number, w: { resolved: number }) => n + w.resolved, 0)).toBeGreaterThanOrEqual(1);
    expect(res.body.recent[0]).toMatchObject({ toStatus: expect.any(String), reference: expect.stringMatching(/^BL-/) });
  });
});

describe('notifications', () => {
  it('tells the author about every status change and lets them mark all as read', async () => {
    const res = await request(app).get('/api/v1/notifications').set('Cookie', citizen);
    const types = res.body.notifications.map((n: { type: string }) => n.type);
    expect(types).toContain('report.statusChanged');
    expect(types).toContain('report.categoryChanged');
    expect(types).toContain('report.analysisDone');
    expect(res.body.unread).toBeGreaterThan(0);

    await request(app).post('/api/v1/notifications/read-all').set('Cookie', citizen);
    expect((await request(app).get('/api/v1/notifications/unread-count').set('Cookie', citizen)).body.unread).toBe(0);
  });
});
