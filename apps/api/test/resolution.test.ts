/**
 * Closing the loop: the team proves the fix with "after" photos (checked by the AI against "before"),
 * and the reporter confirms it with a rating or says it is not fixed, which reopens the report.
 */
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app.ts';
import { prisma } from '../src/db.ts';
import { loginAs, photoWithGps } from './helpers.ts';

const app = createApp();
const BUREIJ = { latitude: 31.4502, longitude: 34.4101 }; // the demo municipality's area

async function reportAndClose(citizen: string, reviewer: string, seed: number, withAfterPhotos = true) {
  const sent = await request(app).post('/api/v1/reports').set('Cookie', citizen)
    .field('description', 'نفايات متراكمة عند مدخل المخيم منذ أسبوع').field('latitude', BUREIJ.latitude).field('longitude', BUREIJ.longitude)
    .attach('images', await photoWithGps(seed), { filename: 'p.jpg', contentType: 'image/jpeg' });
  const id = sent.body.report.id as number;
  const step = (status: string, reason?: string) => request(app).post(`/api/v1/review/reports/${id}/status`).set('Cookie', reviewer).send(reason ? { status, reason } : { status });
  await step('UNDER_REVIEW');
  await step('VERIFIED');
  // "After" photos are not accepted before the work starts.
  if (withAfterPhotos) {
    const tooEarly = await request(app).post(`/api/v1/review/reports/${id}/resolution`).set('Cookie', reviewer)
      .attach('images', await photoWithGps(seed + 50), { filename: 'early.jpg', contentType: 'image/jpeg' });
    expect(tooEarly.status).toBe(409);
  }
  await step('IN_PROGRESS');
  if (withAfterPhotos) {
    const after = await request(app).post(`/api/v1/review/reports/${id}/resolution`).set('Cookie', reviewer)
      .attach('images', await photoWithGps(seed + 100), { filename: 'after.jpg', contentType: 'image/jpeg' });
    expect(after.status).toBe(201);
  }
  expect((await step('CLOSED', 'رُفعت النفايات')).status).toBe(200);
  return id;
}

describe('before / after', () => {
  it('the team adds "after" photos; the AI compares them with the report photos', async () => {
    const citizen = await loginAs(app, 'citizen@balligh.test');
    const reviewer = await loginAs(app, 'reviewer@balligh.test');
    const id = await reportAndClose(citizen, reviewer, 51);

    const mine = await request(app).get(`/api/v1/reports/${id}`).set('Cookie', citizen);
    expect(mine.body.report.afterImages).toHaveLength(1);
    expect(mine.body.report.resolutionCheck).toMatchObject({ samePlace: true, resolved: true });
    expect(mine.body.report.canGiveFeedback).toBe(true);

    // The public page shows it too (the check saw nobody in the photo).
    const ref = (await prisma.report.findUniqueOrThrow({ where: { id } })).reference;
    const pub = await request(app).get(`/api/v1/public/reports/${ref}`);
    expect(pub.body.report.afterImages).toHaveLength(1);
    expect(pub.body.report.feedback).toEqual([]);
  });

  it('only the responsible team can add them, and not before the report is verified', async () => {
    const citizen = await loginAs(app, 'citizen@balligh.test');
    const sent = await request(app).post('/api/v1/reports').set('Cookie', citizen)
      .field('description', 'حفرة في الممر بين الخيام').field('latitude', BUREIJ.latitude).field('longitude', BUREIJ.longitude)
      .attach('images', await photoWithGps(61), { filename: 'p.jpg', contentType: 'image/jpeg' });
    const id = sent.body.report.id;
    const photo = await photoWithGps(161);
    expect((await request(app).post(`/api/v1/review/reports/${id}/resolution`).set('Cookie', citizen).attach('images', photo, 'a.jpg')).status).toBe(403);
    const reviewer = await loginAs(app, 'reviewer@balligh.test');
    const early = await request(app).post(`/api/v1/review/reports/${id}/resolution`).set('Cookie', reviewer).attach('images', photo, { filename: 'a.jpg', contentType: 'image/jpeg' });
    expect(early.status).toBe(409);
  });
});

describe('the reporter closes the loop', () => {
  it('"fixed" records the rating once; the report stays closed', async () => {
    const citizen = await loginAs(app, 'citizen@balligh.test');
    const reviewer = await loginAs(app, 'reviewer@balligh.test');
    const id = await reportAndClose(citizen, reviewer, 71);

    const res = await request(app).post(`/api/v1/reports/${id}/feedback`).set('Cookie', citizen).send({ resolved: true, rating: 5, comment: 'شكراً، المكان نظيف الآن' });
    expect(res.status).toBe(200);
    expect(res.body.report.status).toBe('CLOSED');
    expect(res.body.report.canGiveFeedback).toBe(false);
    expect(res.body.report.feedback.at(-1)).toMatchObject({ resolved: true, rating: 5 });
    // Once per closing.
    expect((await request(app).post(`/api/v1/reports/${id}/feedback`).set('Cookie', citizen).send({ resolved: true, rating: 4 })).status).toBe(409);
  });

  it('"not fixed" needs a reason, reopens the report, and tells the team', async () => {
    const citizen = await loginAs(app, 'citizen@balligh.test');
    const reviewer = await loginAs(app, 'reviewer@balligh.test');
    const id = await reportAndClose(citizen, reviewer, 81, false);

    expect((await request(app).post(`/api/v1/reports/${id}/feedback`).set('Cookie', citizen).send({ resolved: false })).status).toBe(400);
    const res = await request(app).post(`/api/v1/reports/${id}/feedback`).set('Cookie', citizen).send({ resolved: false, comment: 'النفايات عادت في نفس المكان بعد يومين' });
    expect(res.status).toBe(200);
    expect(res.body.report).toMatchObject({ status: 'IN_PROGRESS', reopenCount: 1 });

    const history = await prisma.reportStatusHistory.findMany({ where: { reportId: id }, orderBy: { id: 'asc' } });
    expect(history.at(-1)).toMatchObject({ fromStatus: 'CLOSED', toStatus: 'IN_PROGRESS' });
    expect(history.at(-1)!.reason).toContain('النفايات عادت');
    const reviewerUser = await prisma.user.findUniqueOrThrow({ where: { email: 'reviewer@balligh.test' } });
    expect(await prisma.notification.count({ where: { userId: reviewerUser.id, type: 'report.reopened' } })).toBeGreaterThan(0);

    // The team can close it again, and the reporter can answer again.
    await request(app).post(`/api/v1/review/reports/${id}/status`).set('Cookie', reviewer).send({ status: 'CLOSED', reason: 'أُزيلت النفايات وأُضيفت حاوية' });
    const again = await request(app).get(`/api/v1/reports/${id}`).set('Cookie', citizen);
    expect(again.body.report.canGiveFeedback).toBe(true);
  });

  it('only the reporter answers; analytics count the answers', async () => {
    const citizen = await loginAs(app, 'citizen@balligh.test');
    const reviewer = await loginAs(app, 'reviewer@balligh.test');
    const id = await reportAndClose(citizen, reviewer, 91, false);
    expect((await request(app).post(`/api/v1/reports/${id}/feedback`).set('Cookie', reviewer).send({ resolved: true, rating: 5 })).status).toBe(404);

    const org = await loginAs(app, 'org@balligh.test');
    const orgId = (await prisma.organizationMember.findFirstOrThrow({ where: { user: { email: 'org@balligh.test' } } })).organizationId;
    const a = await request(app).get(`/api/v1/org/${orgId}/analytics`).set('Cookie', org);
    expect(a.body.satisfaction.answers).toBeGreaterThanOrEqual(2);
    expect(a.body.satisfaction.reopened).toBeGreaterThanOrEqual(1);
    expect(a.body.satisfaction.avgRating).toBe(5);
  });

  it('a visitor answers through the private tracking link', async () => {
    const sent = await request(app).post('/api/v1/public/reports')
      .field('description', 'تجمع مياه أمام مدخل المدرسة').field('latitude', BUREIJ.latitude).field('longitude', BUREIJ.longitude)
      .attach('images', await photoWithGps(95), { filename: 'p.jpg', contentType: 'image/jpeg' });
    const { reference, trackingToken } = sent.body;
    const id = (await prisma.report.findUniqueOrThrow({ where: { reference } })).id;
    const reviewer = await loginAs(app, 'reviewer@balligh.test');
    for (const [status, reason] of [['UNDER_REVIEW'], ['VERIFIED'], ['IN_PROGRESS'], ['CLOSED', 'جُففت المياه']] as const) {
      await request(app).post(`/api/v1/review/reports/${id}/status`).set('Cookie', reviewer).send(reason ? { status, reason } : { status });
    }
    const track = await request(app).get(`/api/v1/public/track/${reference}?key=${trackingToken}`);
    expect(track.body.report.canGiveFeedback).toBe(true);
    const res = await request(app).post(`/api/v1/public/track/${reference}/feedback?key=${trackingToken}`).send({ resolved: true, rating: 4 });
    expect(res.status).toBe(200);
    const fb = await prisma.reportFeedback.findFirstOrThrow({ where: { reportId: id } });
    expect(fb).toMatchObject({ userId: null, resolved: true, rating: 4 });
    expect((await request(app).post(`/api/v1/public/track/${reference}/feedback?key=${'f'.repeat(43)}`).send({ resolved: true })).status).toBe(404);
  });
});
