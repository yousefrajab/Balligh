/**
 * Location privacy for displacement sites: a coarser public grid inside camps, a delay before anything
 * reaches the public map, and public times given to the hour only.
 */
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.ts';
import { prisma } from '../src/db.ts';
import { roundForPublic } from '../src/services/geo.ts';
import { publicGridMeters, toHour } from '../src/services/reports.ts';
import { clearSettingsCache, DEFAULT_SETTINGS, setSetting } from '../src/services/settings.ts';
import { loginAs, photoWithGps } from './helpers.ts';

const app = createApp();

async function report(lat: number, lng: number, text: string) {
  const citizen = await loginAs(app, 'citizen@balligh.test');
  const res = await request(app).post('/api/v1/reports').set('Cookie', citizen)
    .field('description', text).field('latitude', lat).field('longitude', lng)
    .attach('images', await photoWithGps(5), { filename: 'p.jpg', contentType: 'image/jpeg' });
  expect(res.status).toBe(201);
  return prisma.report.findUniqueOrThrow({ where: { id: res.body.report.id } });
}

describe('the public grid', () => {
  it('is coarser in camps and displacement sites than in a neighbourhood', () => {
    expect(publicGridMeters(DEFAULT_SETTINGS, 'NEIGHBORHOOD')).toBe(100);
    expect(publicGridMeters(DEFAULT_SETTINGS, 'CAMP')).toBe(250);
    expect(publicGridMeters(DEFAULT_SETTINGS, 'DISPLACEMENT_SITE')).toBe(250);
    expect(publicGridMeters(DEFAULT_SETTINGS, null)).toBe(100);
  });

  it('a report from Mawasi (a displacement site) is published on the 250 m grid', async () => {
    const r = await report(31.35123, 34.26456, 'تجمع مياه صرف بين الخيام في المواصي');
    const expected = roundForPublic(31.35123, 34.26456, 250);
    expect(Number(r.publicLatitude)).toBeCloseTo(expected.lat, 6);
    expect(Number(r.publicLongitude)).toBeCloseTo(expected.lng, 6);
    // The exact spot stays private: it is not the published one.
    expect(Number(r.publicLatitude)).not.toBeCloseTo(31.35123, 4);
  });
});

describe('the public map waits', () => {
  let ref = '';
  beforeAll(async () => {
    await setSetting('privacy.publicDelayMinutes', 60);
    clearSettingsCache();
    const r = await report(31.51234, 34.45678, 'حاوية نفايات ممتلئة قرب السوق منذ أيام');
    await prisma.report.update({ where: { id: r.id }, data: { status: 'VERIFIED', isPubliclyVisible: true } });
    ref = r.reference;
  });
  afterAll(async () => {
    await setSetting('privacy.publicDelayMinutes', 0);
    clearSettingsCache();
  });

  it('a fresh report is not on the public map or its public page yet', async () => {
    const map = await request(app).get('/api/v1/public/reports?status=VERIFIED');
    expect(map.body.reports.map((r: { reference: string }) => r.reference)).not.toContain(ref);
    expect((await request(app).get(`/api/v1/public/reports/${ref}`)).status).toBe(404);
  });

  it('after the delay it is, with its time given to the hour', async () => {
    await prisma.report.update({ where: { reference: ref }, data: { createdAt: new Date(Date.now() - 2 * 3_600_000 - 17 * 60_000) } });
    const page = await request(app).get(`/api/v1/public/reports/${ref}`);
    expect(page.status).toBe(200);
    const created = new Date(page.body.report.createdAt);
    expect(created.getUTCMinutes()).toBe(0);
    expect(created.getUTCSeconds()).toBe(0);
  });

  it('toHour drops minutes and seconds', () => {
    expect(toHour(new Date('2026-11-17T14:37:12.345Z')).toISOString()).toBe('2026-11-17T14:00:00.000Z');
  });
});

describe('browser protections', () => {
  it('every answer carries the security headers', async () => {
    const res = await request(app).get('/api/v1/health');
    expect(res.headers['content-security-policy']).toContain("script-src 'self'");
    expect(res.headers['content-security-policy']).toContain("frame-ancestors 'none'");
    expect(res.headers['permissions-policy']).toContain('geolocation=(self)');
    expect(res.headers['permissions-policy']).toContain('payment=()');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-powered-by']).toBeUndefined();
  });

  it('publishes where to report a vulnerability (RFC 9116)', async () => {
    const res = await request(app).get('/.well-known/security.txt');
    expect(res.status).toBe(200);
    expect(res.text).toMatch(/^Contact: mailto:/m);
    expect(res.text).toMatch(/^Expires: \d{4}-/m);
  });
});
