import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.ts';
import { prisma } from '../src/db.ts';
import { loginAs, photoWithGps } from './helpers.ts';

const app = createApp();
let citizen = '';

beforeAll(async () => {
  citizen = await loginAs(app, 'citizen@balligh.test');
});

describe('image-first draft', () => {
  it('drafts a report from the photo without storing anything', async () => {
    const before = await prisma.reportImage.count();
    const res = await request(app).post('/api/v1/reports/draft').set('Cookie', citizen)
      .attach('images', await photoWithGps(4), { filename: 'p.jpg', contentType: 'image/jpeg' });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ ok: true, notAProblem: false });
    expect(res.body.description.length).toBeGreaterThan(5);
    expect(res.body.questions.length).toBeGreaterThan(0);
    expect(['LOW', 'MEDIUM', 'HIGH', 'CRITICAL']).toContain(res.body.severity);
    const category = await prisma.category.findUnique({ where: { code: res.body.categoryCode } });
    expect(category).not.toBeNull();
    expect(await prisma.reportImage.count()).toBe(before);
    expect(await prisma.report.count()).toBe(0);
    expect(await prisma.auditLog.count({ where: { action: 'report.aiDraft' } })).toBe(1);
  });

  it('rejects non-images and requires sign-in', async () => {
    const bad = await request(app).post('/api/v1/reports/draft').set('Cookie', citizen)
      .attach('images', Buffer.from('not an image at all'), { filename: 'x.jpg', contentType: 'image/jpeg' });
    expect(bad.body.error).toBe('reports.invalidImage');
    expect((await request(app).post('/api/v1/reports/draft')).status).toBe(401);
  });

  it('records where the description came from', async () => {
    const photo = await photoWithGps(5);
    const a = await request(app).post('/api/v1/reports').set('Cookie', citizen)
      .field('description', 'أكياس نفايات متراكمة بجانب الخيام عند المدخل').field('latitude', 31.45).field('longitude', 34.41)
      .field('descriptionOrigin', 'AI_EDITED').attach('images', photo, { filename: 'p.jpg', contentType: 'image/jpeg' });
    const b = await request(app).post('/api/v1/reports').set('Cookie', citizen)
      .field('description', 'تجمع مياه كبير في الطريق بين الخيام').field('latitude', 31.451).field('longitude', 34.411)
      .attach('images', photo, { filename: 'p.jpg', contentType: 'image/jpeg' });
    expect((await prisma.report.findUniqueOrThrow({ where: { id: a.body.report.id } })).descriptionOrigin).toBe('AI_EDITED');
    expect((await prisma.report.findUniqueOrThrow({ where: { id: b.body.report.id } })).descriptionOrigin).toBe('USER');
    const bad = await request(app).post('/api/v1/reports').set('Cookie', citizen)
      .field('description', 'وصف كافٍ لمشكلة في الشارع العام').field('latitude', 31.45).field('longitude', 34.41)
      .field('descriptionOrigin', 'ROBOT').attach('images', photo, { filename: 'p.jpg', contentType: 'image/jpeg' });
    expect(bad.status).toBe(422);
  });
});
