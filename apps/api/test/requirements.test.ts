/**
 * Acceptance tests named after the research document's requirements (chapter 4). Each test checks one
 * behaviour the document asks for; docs/REQUIREMENTS.md maps every requirement to its tests.
 */
import request from 'supertest';
import { afterAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.ts';
import { prisma } from '../src/db.ts';
import { humanReviewReasons } from '../src/services/reports.ts';
import { setSetting } from '../src/services/settings.ts';
import { loginAs, photoWithGps } from './helpers.ts';

const app = createApp();
// Bureij camp: inside the demo municipality's area, so its reviewer handles it.
const BUREIJ = { latitude: 31.4502, longitude: 34.4101 };
const WRONG_KEY = 'f'.repeat(43);

async function guestReport(description: string, seed = 21) {
  return request(app).post('/api/v1/public/reports')
    .field('description', description).field('latitude', BUREIJ.latitude).field('longitude', BUREIJ.longitude)
    .attach('images', await photoWithGps(seed), { filename: 'p.jpg', contentType: 'image/jpeg' });
}

describe('FR-03 / 4.4.1: a visitor reports without an account', () => {
  afterAll(() => setSetting('reports.allowGuests', true));

  it('creates the report with no author, analyses it, and returns a private tracking link', async () => {
    const res = await guestReport('مياه راكدة كبيرة أمام مدخل المخيم منذ يومين');
    expect(res.status).toBe(201);
    expect(res.body.reference).toMatch(/^BL-\d{4}-\d{6}$/);
    expect(res.body.trackingToken.length).toBeGreaterThanOrEqual(32);

    const report = await prisma.report.findUniqueOrThrow({ where: { reference: res.body.reference }, include: { analyses: true, images: true } });
    expect(report.authorId).toBeNull();
    expect(report.trackingTokenHash).not.toBe(res.body.trackingToken); // stored hashed only
    expect(report.images).toHaveLength(1);
    expect(report.analyses[0].status).toBe('DONE'); // FR-06 (offline mock in tests)

    // The visitor follows it with the link; a wrong key reveals nothing.
    const track = await request(app).get(`/api/v1/public/track/${res.body.reference}?key=${res.body.trackingToken}`);
    expect(track.status).toBe(200);
    expect(track.body.report).toMatchObject({ reference: res.body.reference, status: 'NEW' });
    expect(track.body.report.history).toHaveLength(1);
    expect((await request(app).get(`/api/v1/public/track/${res.body.reference}?key=${WRONG_KEY}`)).status).toBe(404);

    // The responsible reviewer gets it in the queue like any other report.
    const reviewer = await loginAs(app, 'reviewer@balligh.test');
    const queue = await request(app).get(`/api/v1/review/reports?search=${res.body.reference}`).set('Cookie', reviewer);
    expect(queue.body.reports.map((r: { reference: string }) => r.reference)).toContain(res.body.reference);
  });

  it('FR-04: validates the fields and the image before accepting', async () => {
    const noImage = await request(app).post('/api/v1/public/reports')
      .field('description', 'وصف كافٍ لمشكلة في الشارع').field('latitude', BUREIJ.latitude).field('longitude', BUREIJ.longitude);
    expect(noImage.status).toBe(400);
    const short = await guestReport('قصير');
    expect(short.status).toBe(422);
    const notImage = await request(app).post('/api/v1/public/reports')
      .field('description', 'وصف كافٍ لمشكلة في الشارع').field('latitude', BUREIJ.latitude).field('longitude', BUREIJ.longitude)
      .attach('images', Buffer.from('not an image'), { filename: 'a.txt', contentType: 'text/plain' });
    expect(notImage.status).toBe(400);
  });

  it('can be switched off by the administrator', async () => {
    await setSetting('reports.allowGuests', false);
    const res = await guestReport('نفايات متراكمة بجانب الخيام منذ أسبوع');
    expect(res.status).toBe(403);
    expect(res.body.error).toBe('reports.guestsDisabled');
    await setSetting('reports.allowGuests', true);
  });

  it('NFR-05: visitors reach only the public submission functions', async () => {
    expect((await request(app).get('/api/v1/review/reports')).status).toBe(401);
    expect((await request(app).get('/api/v1/admin/settings')).status).toBe(401);
    expect((await request(app).get('/api/v1/reports/mine')).status).toBe(401);
  });
});

describe('4.6.1: statuses Pending → Under review → In progress → Resolved, with history (FR-14)', () => {
  it('moves through "in progress" and records every change', async () => {
    const created = await guestReport('حفرة كبيرة في الممر الرئيسي تعيق المرور', 22);
    const id = (await prisma.report.findUniqueOrThrow({ where: { reference: created.body.reference } })).id;
    const reviewer = await loginAs(app, 'reviewer@balligh.test');
    const step = (status: string, reason?: string) =>
      request(app).post(`/api/v1/review/reports/${id}/status`).set('Cookie', reviewer).send(reason ? { status, reason } : { status });

    expect((await step('UNDER_REVIEW')).status).toBe(200);
    expect((await step('VERIFIED')).status).toBe(200);
    const inProgress = await step('IN_PROGRESS');
    expect(inProgress.status).toBe(200);
    expect(inProgress.body.report.status).toBe('IN_PROGRESS');
    // In progress stays on the public map.
    expect((await prisma.report.findUniqueOrThrow({ where: { id } })).isPubliclyVisible).toBe(true);
    expect((await step('CLOSED', 'رُدمت الحفرة')).status).toBe(200);

    const history = await prisma.reportStatusHistory.findMany({ where: { reportId: id }, orderBy: { id: 'asc' } });
    expect(history.map((h) => h.toStatus)).toEqual(['NEW', 'UNDER_REVIEW', 'VERIFIED', 'IN_PROGRESS', 'CLOSED']);
    expect(history.at(-1)!.reason).toBe('رُدمت الحفرة');
  });
});

describe('4.6.2 / NFR-10: AI output is advisory and flagged for human review', () => {
  it('flags the risky cases', () => {
    const base = { category: 'WASTE', image_text_consistent: true, contains_people_or_faces: false, severity: 'LOW' };
    expect(humanReviewReasons(base, true, null, 1)).toEqual([]);
    expect(humanReviewReasons(base, false, null, 1)).toEqual(['lowConfidence']);
    expect(humanReviewReasons({ ...base, image_text_consistent: false, severity: 'CRITICAL' }, true, null, 1)).toEqual(['imageTextMismatch', 'highSeverity']);
    expect(humanReviewReasons(base, true, 2, 1)).toEqual(['differsFromReporter']);
    expect(humanReviewReasons({ ...base, category: 'NOT_A_PROBLEM' }, true, null, null)).toEqual(['notAProblem']);
  });

  it('FR-09: the reviewer corrects the category and the extracted summary', async () => {
    const created = await guestReport('أكياس نفايات متراكمة عند المدخل', 23);
    const report = await prisma.report.findUniqueOrThrow({ where: { reference: created.body.reference }, include: { analyses: true } });
    expect(typeof report.analyses[0].needsHumanReview).toBe('boolean');
    const reviewer = await loginAs(app, 'reviewer@balligh.test');
    const res = await request(app).patch(`/api/v1/review/reports/${report.id}`).set('Cookie', reviewer)
      .send({ categoryCode: 'WASTE', summary: 'أكياس نفايات متراكمة عند مدخل المخيم الشمالي' });
    expect(res.status).toBe(200);
    expect(res.body.report.category.code).toBe('WASTE');
    expect(res.body.report.summary).toBe('أكياس نفايات متراكمة عند مدخل المخيم الشمالي');
  });
});
