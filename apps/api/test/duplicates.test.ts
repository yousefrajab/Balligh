import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.ts';
import { prisma } from '../src/db.ts';
import { lexicalSimilarity } from '../src/services/ai.ts';
import { combineScores } from '../src/services/duplicates.ts';
import { reliefReviewer, loginAs, photoWithGps } from './helpers.ts';

const app = createApp();
let citizen = '';
let reviewer = '';
let admin = '';
const ids = { original: 0, copy: 0, different: 0, far: 0, mawasiA: 0, mawasiB: 0 };

async function submit(lat: number, lng: number, description: string, photoSeed: number) {
  const res = await request(app).post('/api/v1/reports').set('Cookie', citizen)
    .field('description', description).field('latitude', lat).field('longitude', lng)
    .attach('images', await photoWithGps(photoSeed), { filename: 'p.jpg', contentType: 'image/jpeg' });
  expect(res.status).toBe(201);
  return res.body.report.id as number;
}

beforeAll(async () => {
  citizen = await loginAs(app, 'citizen@balligh.test');
  reviewer = await loginAs(app, 'reviewer@balligh.test');
  admin = await loginAs(app, 'admin@balligh.test');
  // Bureij camp: the same pile of rubbish reported twice, ~30 m apart, with the same photo.
  ids.original = await submit(31.4500, 34.4100, 'نفايات متراكمة عند مدخل المخيم بجانب المدرسة', 1);
  ids.copy = await submit(31.4502, 34.4102, 'تراكم النفايات عند مدخل المخيم قرب المدرسة', 1);
  // Nearby but a different problem; and the same problem text far away.
  ids.different = await submit(31.4508, 34.4106, 'أسلاك كهرباء مكشوفة على عمود مائل', 7);
  ids.far = await submit(31.4560, 34.4180, 'نفايات متراكمة عند مدخل المخيم بجانب المدرسة', 1);
  // Khan Younis (the other organization's area).
  ids.mawasiA = await submit(31.3500, 34.2600, 'تجمع مياه أمطار كبير بين الخيام', 3);
  ids.mawasiB = await submit(31.3501, 34.2601, 'تجمّع مياه الأمطار بين الخيام', 3);
});

describe('scoring', () => {
  it('scales the weights up when a signal is missing', () => {
    const w = { distance: 0.35, time: 0.15, category: 0.2, text: 0.2, image: 0.1 };
    expect(combineScores({ distance: 1, time: 1, category: 1, text: 1, image: 1 }, w)).toBeCloseTo(1);
    // without text/image, a perfect distance/time/category pair still scores 1
    expect(combineScores({ distance: 1, time: 1, category: 1, text: null, image: null }, w)).toBeCloseTo(1);
    expect(combineScores({ distance: 0.5, time: 1, category: 0, text: null, image: null }, w)).toBeCloseTo((0.175 + 0.15) / 0.7);
  });

  it('compares Arabic texts after normalisation', () => {
    expect(lexicalSimilarity('النفايات متراكمة', 'نفايات متراكمة')).toBe(1);
    expect(lexicalSimilarity('تجمّع مياه', 'تجمع مياه')).toBe(1);
    expect(lexicalSimilarity('نفايات', 'أسلاك كهرباء')).toBe(0);
  });
});

describe('detection', () => {
  it('flags the near-identical report, newer pointing at older, with every signal recorded', async () => {
    const c = await prisma.duplicateCandidate.findFirstOrThrow({ where: { reportId: ids.copy, matchId: ids.original } });
    expect(c.decision).toBe('PENDING');
    expect(c.totalScore).toBeGreaterThanOrEqual(0.65);
    expect(c.distanceMeters).toBeLessThan(40);
    expect(c.categoryScore).toBe(1);
    expect(c.imageScore).toBe(1);
    expect(c.textScore).toBeGreaterThan(0);
  });

  it('ignores a different problem next door and the same problem far away', async () => {
    const involving = (id: number) => prisma.duplicateCandidate.count({ where: { OR: [{ reportId: id }, { matchId: id }] } });
    expect(await involving(ids.different)).toBe(0);
    expect(await involving(ids.far)).toBe(0);
  });
});

describe('reviewer decisions', () => {
  it('lists only pairs inside the reviewer scope', async () => {
    const mine = await request(app).get('/api/v1/review/duplicates').set('Cookie', reviewer);
    expect(mine.body.candidates).toHaveLength(1);
    expect(mine.body.candidates[0].report.id).toBe(ids.copy);
    expect(mine.body.candidates[0].match.id).toBe(ids.original);
    const all = await request(app).get('/api/v1/review/duplicates').set('Cookie', admin);
    expect(all.body.total).toBe(2);
    const stats = await request(app).get('/api/v1/review/stats').set('Cookie', reviewer);
    expect(stats.body.pendingDuplicates).toBe(1);
  });

  it('shows candidates on the report page', async () => {
    const res = await request(app).get(`/api/v1/review/reports/${ids.original}`).set('Cookie', reviewer);
    expect(res.body.candidates).toEqual([expect.objectContaining({ otherId: ids.copy })]);
  });

  it('merging hides the copy, links it to the original, raises its priority and tells the author', async () => {
    const before = (await prisma.report.findUniqueOrThrow({ where: { id: ids.original } })).priorityScore;
    const pair = await prisma.duplicateCandidate.findFirstOrThrow({ where: { reportId: ids.copy } });
    const res = await request(app).post(`/api/v1/review/duplicates/${pair.id}/decide`).set('Cookie', reviewer).send({ decision: 'CONFIRMED' });
    expect(res.body).toMatchObject({ originalId: ids.original, duplicateId: ids.copy });

    const copy = await prisma.report.findUniqueOrThrow({ where: { id: ids.copy } });
    expect(copy).toMatchObject({ status: 'DUPLICATE', duplicateOfId: ids.original, isPubliclyVisible: false });
    const original = await prisma.report.findUniqueOrThrow({ where: { id: ids.original } });
    expect(original.priorityScore).toBeGreaterThan(before);
    expect(await prisma.notification.count({ where: { type: 'report.markedDuplicate' } })).toBe(1);

    const details = await request(app).get(`/api/v1/review/reports/${ids.original}`).set('Cookie', reviewer);
    expect(details.body.duplicates.map((d: { id: number }) => d.id)).toEqual([ids.copy]);

    const again = await request(app).post(`/api/v1/review/duplicates/${pair.id}/decide`).set('Cookie', reviewer).send({ decision: 'CONFIRMED' });
    expect(again.status).toBe(409);
  });

  it('un-merging restores the copy and the original priority', async () => {
    const before = (await prisma.report.findUniqueOrThrow({ where: { id: ids.original } })).priorityScore;
    await request(app).post(`/api/v1/review/reports/${ids.copy}/status`).set('Cookie', reviewer).send({ status: 'UNDER_REVIEW' });
    const copy = await prisma.report.findUniqueOrThrow({ where: { id: ids.copy } });
    expect(copy).toMatchObject({ status: 'UNDER_REVIEW', duplicateOfId: null });
    expect((await prisma.report.findUniqueOrThrow({ where: { id: ids.original } })).priorityScore).toBeLessThan(before);
    expect((await prisma.duplicateCandidate.findFirstOrThrow({ where: { reportId: ids.copy } })).decision).toBe('REJECTED');
  });

  it('a report already resolved and closed is never marked as a duplicate: its cycle is over', async () => {
    const pair = await prisma.duplicateCandidate.findFirstOrThrow({ where: { reportId: ids.copy } });
    const copy = await prisma.report.findUniqueOrThrow({ where: { id: ids.copy } });
    await prisma.report.update({ where: { id: ids.copy }, data: { status: 'CLOSED' } });
    await prisma.duplicateCandidate.update({ where: { id: pair.id }, data: { decision: 'PENDING' } });
    const res = await request(app).post(`/api/v1/review/duplicates/${pair.id}/decide`).set('Cookie', reviewer).send({ decision: 'CONFIRMED' });
    expect(res.status).toBe(409);
    expect(res.body.error).toBe('duplicates.duplicateClosed');
    expect((await prisma.report.findUniqueOrThrow({ where: { id: ids.copy } })).status).toBe('CLOSED');
    await prisma.report.update({ where: { id: ids.copy }, data: { status: copy.status } });
    await prisma.duplicateCandidate.update({ where: { id: pair.id }, data: { decision: 'REJECTED' } });
  });

  it('"not duplicates" closes the question for good', async () => {
    const pair = await prisma.duplicateCandidate.findFirstOrThrow({ where: { reportId: ids.mawasiB } });
    expect((await request(app).post(`/api/v1/review/duplicates/${pair.id}/decide`).set('Cookie', reviewer).send({ decision: 'REJECTED' })).status).toBe(404);
    // The system admin oversees but does not decide; the relief organization's own reviewer does.
    expect((await request(app).post(`/api/v1/review/duplicates/${pair.id}/decide`).set('Cookie', admin).send({ decision: 'REJECTED' })).body.error).toBe('review.adminOversight');
    expect((await request(app).post(`/api/v1/review/duplicates/${pair.id}/decide`).set('Cookie', await reliefReviewer(app)).send({ decision: 'REJECTED' })).status).toBe(200);
    // re-analysing does not reopen a decided pair
    await request(app).post(`/api/v1/reports/${ids.mawasiB}/reanalyze`).set('Cookie', citizen);
    const rows = await prisma.duplicateCandidate.findMany({ where: { reportId: ids.mawasiB } });
    expect(rows.map((r) => r.decision)).toEqual(['REJECTED']);
  });
});

describe('operations map', () => {
  it('returns exact positions inside the scope, filtered by status', async () => {
    const res = await request(app).get('/api/v1/review/map').set('Cookie', reviewer);
    const pointIds = res.body.points.map((p: { id: number }) => p.id);
    expect(pointIds).toContain(ids.original);
    expect(pointIds).not.toContain(ids.mawasiA);
    const original = res.body.points.find((p: { id: number }) => p.id === ids.original);
    expect(original.latitude).toBeCloseTo(31.45, 6);

    const onlyReview = await request(app).get('/api/v1/review/map?statuses=UNDER_REVIEW').set('Cookie', reviewer);
    expect(onlyReview.body.points.map((p: { id: number }) => p.id)).toEqual([ids.copy]);
    expect((await request(app).get('/api/v1/review/map').set('Cookie', citizen)).status).toBe(403);
  });
});
