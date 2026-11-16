import { writeFileSync } from 'node:fs';
import { strFromU8, unzipSync } from 'fflate';
import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.ts';
import { prisma } from '../src/db.ts';
import { bucketFor, bucketStart, csvCell, parseRange, percentile, rangeQuery } from '../src/services/analytics.ts';
import { loginAs, photoWithGps } from './helpers.ts';

const app = createApp();
let citizen = '';
let reviewer = '';
let orgAdmin = '';
let admin = '';
let orgId = 0;
const ids: number[] = [];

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
  orgId = (await prisma.organization.findUniqueOrThrow({ where: { slug: 'demo-municipality' } })).id;
  ids.push(await submit(31.45, 34.41, 'نفايات متراكمة قرب المدرسة', 1));             // Bureij → municipality
  ids.push(await submit(31.52, 34.45, 'تجمع مياه أمطار في الشارع', 2));               // Gaza City → municipality
  ids.push(await submit(31.35, 34.26, 'أسلاك كهرباء مكشوفة بين الخيام', 3));          // Mawasi → relief org
  // Review: verify the first (AI said WASTE, reviewer agrees), verify the second after correcting its category.
  await request(app).post(`/api/v1/review/reports/${ids[0]}/status`).set('Cookie', reviewer).send({ status: 'VERIFIED' });
  await request(app).patch(`/api/v1/review/reports/${ids[1]}`).set('Cookie', reviewer).send({ categoryCode: 'BLOCKED_DRAIN' });
  await request(app).post(`/api/v1/review/reports/${ids[1]}/status`).set('Cookie', reviewer).send({ status: 'VERIFIED' });
});

describe('helpers', () => {
  it('picks a sensible bucket size and whole-day ranges', () => {
    const q = rangeQuery.parse({ from: '2026-11-01', to: '2026-11-07' });
    const r = parseRange(q.from, q.to);
    expect([r.from.getDate(), r.from.getHours()]).toEqual([1, 0]);
    expect([r.to.getDate(), r.to.getHours(), r.to.getMinutes()]).toEqual([7, 23, 59]);
    expect(bucketFor(r)).toBe('day');
    const year = rangeQuery.parse({ from: '2026-01-01', to: '2026-11-07' });
    expect(bucketFor(parseRange(year.from, year.to))).toBe('month');
    // weeks start on Saturday
    expect(bucketStart(new Date(2026, 10, 11), 'week').getDay()).toBe(6);
  });

  it('computes percentiles', () => {
    expect(percentile([], 0.5)).toBeNull();
    expect(percentile([1, 2, 3, 4], 0.5)).toBe(2.5);
    expect(percentile([10, 1, 5], 0.9)).toBe(9);
  });

  it('keeps spreadsheet formulas out of CSV cells', () => {
    expect(csvCell('=HYPERLINK("x")')).toBe(`"'=HYPERLINK(""x"")"`);
    expect(csvCell('نص، مع فاصلة, هنا')).toBe('"نص، مع فاصلة, هنا"');
    expect(csvCell(42)).toBe('42');
    expect(csvCell(null)).toBe('');
  });
});

describe('analytics', () => {
  it('the public sees published reports only', async () => {
    const res = await request(app).get('/api/v1/public/stats');
    expect(res.body.received).toBe(3);
    expect(res.body.totals.received).toBe(2); // the two verified ones
    expect(res.body.ai).toBeUndefined();
    expect(res.body.reviewers).toBeUndefined();
    expect(res.body.byCategory.map((c: { code: string }) => c.code).sort()).toEqual(['BLOCKED_DRAIN', 'WASTE']);
  });

  it('an organization sees its own areas, review speed, reviewers and AI agreement', async () => {
    const res = await request(app).get(`/api/v1/org/${orgId}/analytics`).set('Cookie', orgAdmin);
    expect(res.body.totals).toMatchObject({ received: 2, published: 2, open: 0 });
    expect(res.body.byArea).toHaveLength(2);
    expect(res.body.byArea.map((a: { name: string }) => a.name)).toEqual(expect.arrayContaining(['مدينة غزة', 'مخيم البريج']));
    expect(res.body.timing.medianHoursToReview).not.toBeNull();
    expect(res.body.reviewers).toEqual([expect.objectContaining({ name: 'المراجع', actions: 2, verified: 2 })]);
    // AI got WASTE right and WATER_POOLING wrong (reviewer changed it to BLOCKED_DRAIN): 50%
    expect(res.body.ai).toMatchObject({ checkedByReviewers: 2, agreementRate: 50, topMistakes: [{ from: 'WATER_POOLING', to: 'BLOCKED_DRAIN', count: 1 }] });
    const sum = res.body.series.reduce((a: number, b: { received: number }) => a + b.received, 0);
    expect(sum).toBe(2);
  });

  it('admins see everything, or one organization', async () => {
    const all = await request(app).get('/api/v1/admin/analytics').set('Cookie', admin);
    expect(all.body.totals.received).toBe(3);
    expect(all.body.byArea.map((a: { organization: string }) => a.organization)).toContain('جمعية إغاثة تجريبية');
    const one = await request(app).get(`/api/v1/admin/analytics?orgId=${orgId}`).set('Cookie', admin);
    expect(one.body.totals.received).toBe(2);
  });

  it('respects the date range and rejects a reversed one', async () => {
    const old = await request(app).get('/api/v1/admin/analytics?from=2025-01-01&to=2025-02-01').set('Cookie', admin);
    expect(old.body.totals.received).toBe(0);
    expect((await request(app).get('/api/v1/admin/analytics?from=2026-02-01&to=2026-01-01').set('Cookie', admin)).status).toBe(422);
  });
});

describe('CSV export', () => {
  it('exports the organization reports for Excel, without reporter identity, and logs the export', async () => {
    const res = await request(app).get(`/api/v1/org/${orgId}/export.csv`).set('Cookie', orgAdmin);
    expect(res.headers['content-type']).toContain('text/csv');
    expect(res.headers['content-disposition']).toMatch(/attachment; filename="balligh-org-\d+-/);
    expect(res.text.charCodeAt(0)).toBe(0xfeff);
    const lines = res.text.trim().split('\r\n');
    expect(lines).toHaveLength(3); // header + 2 reports
    expect(lines[0]).toContain('الرقم');
    expect(res.text).not.toContain('citizen@balligh.test');
    expect(res.text).not.toContain('مواطن مُبلّغ');
    expect(await prisma.auditLog.count({ where: { action: 'export.csv' } })).toBe(1);
  });

  it('is closed to reviewers and citizens', async () => {
    expect((await request(app).get(`/api/v1/org/${orgId}/export.csv`).set('Cookie', reviewer)).status).toBe(403);
    expect((await request(app).get('/api/v1/admin/export.csv').set('Cookie', citizen)).status).toBe(403);
  });
});

describe('Excel report', () => {
  it('builds an illustrated workbook: summary, charts, every report, no reporter identity', async () => {
    const res = await request(app).get(`/api/v1/org/${orgId}/export.xlsx`).set('Cookie', orgAdmin).buffer(true)
      .parse((r, cb) => { const chunks: Buffer[] = []; r.on('data', (c: Buffer) => chunks.push(c)); r.on('end', () => cb(null, Buffer.concat(chunks))); });
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain('spreadsheetml');
    expect(res.headers['content-disposition']).toMatch(/attachment; filename="balligh-org-\d+-.*\.xlsx"/);
    const files = unzipSync(new Uint8Array(res.body as Buffer));
    const names = Object.keys(files);
    expect(names).toContain('xl/workbook.xml');
    expect(names.filter((n) => /^xl\/charts\/chart\d+\.xml$/.test(n)).length).toBeGreaterThanOrEqual(4);
    const all = names.map((n) => strFromU8(files[n])).join(' ');
    expect(strFromU8(files['xl/workbook.xml'])).toContain('الملخص');
    expect(all).toContain('rightToLeft="1"');
    expect(all).not.toContain('citizen@balligh.test');
    expect(all).not.toContain('مواطن مُبلّغ');
    if (process.env.XLSX_OUT) writeFileSync(process.env.XLSX_OUT, res.body as Buffer);
    expect(await prisma.auditLog.count({ where: { action: 'export.xlsx' } })).toBe(1);
  });

  it('is closed to reviewers and citizens', async () => {
    expect((await request(app).get(`/api/v1/org/${orgId}/export.xlsx`).set('Cookie', reviewer)).status).toBe(403);
    expect((await request(app).get('/api/v1/admin/export.xlsx').set('Cookie', citizen)).status).toBe(403);
  });
});
