import { readFile } from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.ts';
import { prisma } from '../src/db.ts';
import { UPLOAD_ROOT } from '../src/services/images.ts';
import { loginAs, photoWithGps } from './helpers.ts';

const app = createApp();
// A point in Gaza City (any coordinates work; these keep the test realistic).
const LAT = 31.5017;
const LNG = 34.4668;

let citizen = '';
let other = '';
let reviewer = '';
let reportId = 0;

beforeAll(async () => {
  citizen = await loginAs(app, 'citizen@balligh.test');
  reviewer = await loginAs(app, 'reviewer@balligh.test');
  await request(app).post('/api/v1/auth/register').send({ name: 'جار', email: 'neighbour@example.com', password: 'secret123' });
  other = await loginAs(app, 'neighbour@example.com', 'secret123');
});

function submit(cookie: string, fields: Record<string, string | number>, images: Buffer[]) {
  let req = request(app).post('/api/v1/reports').set('Cookie', cookie);
  for (const [k, v] of Object.entries(fields)) req = req.field(k, String(v));
  for (const [i, img] of images.entries()) req = req.attach('images', img, { filename: `p${i}.jpg`, contentType: 'image/jpeg' });
  return req;
}

describe('creating reports', () => {
  it('requires sign-in, a photo and a real description', async () => {
    expect((await request(app).post('/api/v1/reports')).status).toBe(401);

    const noPhoto = await submit(citizen, { description: 'نفايات متراكمة قرب المدرسة', latitude: LAT, longitude: LNG }, []);
    expect(noPhoto.body.error).toBe('reports.imageRequired');

    const short = await submit(citizen, { description: 'زبالة', latitude: LAT, longitude: LNG }, [await photoWithGps()]);
    expect(short.status).toBe(422);
    expect(short.body.fields.description).toBe('validation.descriptionMin');
  });

  it('rejects files that are not images', async () => {
    const res = await request(app).post('/api/v1/reports').set('Cookie', citizen)
      .field('description', 'نفايات متراكمة قرب المدرسة منذ أيام').field('latitude', LAT).field('longitude', LNG)
      .attach('images', Buffer.from('not an image at all'), { filename: 'x.jpg', contentType: 'image/jpeg' });
    expect(res.body.error).toBe('reports.invalidImage');
  });

  it('stores the report, strips photo GPS, rounds the public position and runs the analysis', async () => {
    const res = await submit(citizen, {
      description: 'أكياس نفايات متراكمة بجانب الخيام منذ أسبوع والأطفال يلعبون حولها',
      latitude: LAT, longitude: LNG, accuracy: 12,
    }, [await photoWithGps(1), await photoWithGps(2)]);

    expect(res.status).toBe(201);
    const r = res.body.report;
    reportId = r.id;
    expect(r.reference).toMatch(/^BL-\d{4}-\d{6}$/);
    expect(r.status).toBe('NEW');
    expect(r.images).toHaveLength(2);

    // Mock AI: keyword "نفايات" → waste; "الأطفال" → high severity
    expect(r.aiStatus).toBe('DONE');
    expect(r.category.code).toBe('WASTE');
    expect(r.severity).toBe('HIGH');
    expect(r.summary).toContain('النفايات');
    expect(r.priorityScore).toBeGreaterThan(0);

    // Photo on disk: re-encoded, no EXIF at all (so no GPS)
    const stored = await readFile(path.join(UPLOAD_ROOT, r.images[0].url.replace('/uploads/', '')));
    const meta = await sharp(stored).metadata();
    expect(meta.exif).toBeUndefined();

    // Public position is snapped (≈100 m), exact one is kept for reviewers
    const row = await prisma.report.findUniqueOrThrow({ where: { id: r.id } });
    expect(Number(row.latitude)).toBeCloseTo(LAT, 6);
    expect(Number(row.publicLatitude)).not.toBe(LAT);
    expect(Math.abs(Number(row.publicLatitude) - LAT)).toBeLessThan(0.001);
    expect(row.isPubliclyVisible).toBe(false);

    const history = await prisma.reportStatusHistory.findMany({ where: { reportId: r.id } });
    expect(history.map((h) => h.toStatus)).toEqual(['NEW']);
    expect(await prisma.aiAnalysis.count({ where: { reportId: r.id, method: 'IMAGE_TEXT', status: 'DONE' } })).toBe(1);
  });

  it("keeps the reporter's own category choice over the AI suggestion", async () => {
    const res = await submit(citizen, {
      description: 'نفايات كثيرة لكنها تسد المصرف أمام البيت', latitude: LAT + 0.01, longitude: LNG, categoryCode: 'BLOCKED_DRAIN',
    }, [await photoWithGps(3)]);
    expect(res.body.report.category.code).toBe('BLOCKED_DRAIN');
  });
});

describe('viewing and following reports', () => {
  it('lists my reports with counts by status', async () => {
    const res = await request(app).get('/api/v1/reports/mine').set('Cookie', citizen);
    expect(res.body.total).toBe(2);
    expect(res.body.countsByStatus.NEW).toBe(2);
    const search = await request(app).get('/api/v1/reports/mine?search=المصرف').set('Cookie', citizen);
    expect(search.body.total).toBe(1);
  });

  it('shows a report to its author and to reviewers, not to other citizens', async () => {
    const mine = await request(app).get(`/api/v1/reports/${reportId}`).set('Cookie', citizen);
    expect(mine.status).toBe(200);
    expect(mine.body.isOwner).toBe(true);
    expect(mine.body.analysis.categoryCode).toBe('WASTE');
    expect(mine.body.history).toHaveLength(1);

    expect((await request(app).get(`/api/v1/reports/${reportId}`).set('Cookie', other)).status).toBe(404);
    expect((await request(app).get(`/api/v1/reports/${reportId}`).set('Cookie', reviewer)).status).toBe(200);
  });

  it('suggests nearby open reports and lets neighbours confirm instead of re-reporting', async () => {
    const near = await request(app).get(`/api/v1/reports/nearby?lat=${LAT + 0.0003}&lng=${LNG}`).set('Cookie', other);
    expect(near.body.reports[0]).toMatchObject({ id: reportId, mine: false });
    expect(near.body.reports[0].distanceMeters).toBeGreaterThan(20);
    expect(near.body.reports[0].distanceMeters).toBeLessThan(50);

    const before = (await prisma.report.findUniqueOrThrow({ where: { id: reportId } })).priorityScore;
    const ok = await request(app).post(`/api/v1/reports/${reportId}/confirm`).set('Cookie', other);
    expect(ok.body.confirmationsCount).toBe(1);
    const again = await request(app).post(`/api/v1/reports/${reportId}/confirm`).set('Cookie', other);
    expect(again.body.confirmationsCount).toBe(1); // once per person
    expect((await prisma.report.findUniqueOrThrow({ where: { id: reportId } })).priorityScore).toBeGreaterThan(before);

    const own = await request(app).post(`/api/v1/reports/${reportId}/confirm`).set('Cookie', citizen);
    expect(own.body.error).toBe('reports.cannotConfirmOwn');
  });

  it('lets the author correct the category while the report is new', async () => {
    const res = await request(app).patch(`/api/v1/reports/${reportId}/category`).set('Cookie', citizen).send({ categoryCode: 'PEST' });
    expect(res.body.report.category.code).toBe('PEST');
    const bad = await request(app).patch(`/api/v1/reports/${reportId}/category`).set('Cookie', citizen).send({ categoryCode: 'NOPE' });
    expect(bad.body.error).toBe('reports.unknownCategory');
  });
});

describe('public map', () => {
  it('publishes only reports marked public, at the rounded position and without the author', async () => {
    expect((await request(app).get('/api/v1/public/reports')).body.reports).toHaveLength(0);

    await prisma.report.update({ where: { id: reportId }, data: { status: 'VERIFIED', isPubliclyVisible: true } });
    const res = await request(app).get('/api/v1/public/reports');
    expect(res.body.reports).toHaveLength(1);
    const pub = res.body.reports[0];
    expect(pub.latitude).not.toBe(LAT);
    expect(pub).not.toHaveProperty('authorId');
    expect(pub).not.toHaveProperty('description');
    expect(JSON.stringify(pub)).not.toContain('citizen@balligh.test');

    const one = await request(app).get(`/api/v1/public/reports/${pub.reference}`);
    expect(one.body.report.reference).toBe(pub.reference);

    const outside = await request(app).get('/api/v1/public/reports?bbox=35,32,35.1,32.1');
    expect(outside.body.reports).toHaveLength(0);
  });
});
