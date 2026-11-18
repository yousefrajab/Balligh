/**
 * Open data in HXL: the hashtag row, published reports only, no identity, rounded positions and times,
 * the sector of each problem type, and spreadsheet safety.
 */
import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.ts';
import { clearCache } from '../src/lib/cache.ts';
import { prisma } from '../src/db.ts';
import { areasDataset, reportsDataset, SECTOR, toCsv } from '../src/services/hxl.ts';

const app = createApp();
let n = 0;

async function report(code: string, status: string, extra: Record<string, unknown> = {}) {
  const [category, area, citizen] = await Promise.all([
    prisma.category.findUniqueOrThrow({ where: { code } }),
    prisma.area.findFirstOrThrow({ where: { name: 'مخيم البريج' } }),
    prisma.user.findUniqueOrThrow({ where: { email: 'citizen@balligh.test' } }),
  ]);
  return prisma.report.create({
    data: {
      reference: `BL-2026-8${String(++n).padStart(5, '0')}`, description: 'وصف خاص لا يُنشر أبداً', categoryId: category.id, areaId: area.id, authorId: citizen.id,
      latitude: 31.4401234, longitude: 34.4101234, publicLatitude: 31.44, publicLongitude: 34.41, status: status as 'NEW', isPubliclyVisible: status !== 'NEW',
      createdAt: new Date('2026-11-10T09:47:31Z'), ...extra,
    },
  });
}

beforeAll(async () => {
  await report('SEWAGE_LEAK', 'VERIFIED', { severity: 'HIGH' });
  await report('DAMAGED_WALKWAY', 'CLOSED', { closedAt: new Date('2026-11-12T15:20:00Z') });
  await report('WASTE', 'NEW'); // not reviewed: never in the open data
  clearCache('public:');
});

describe('the HXL files', () => {
  it('have a header row, then the hashtag row, then the data', async () => {
    const res = await request(app).get('/api/v1/public/open-data/reports.csv');
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain('text/csv');
    expect(res.headers['access-control-allow-origin']).toBe('*');
    const lines = res.text.replace(/^﻿/, '').trim().split('\r\n');
    expect(lines[1].split(',').every((c) => c.startsWith('#'))).toBe(true);
    expect(lines[1]).toContain('#geo+lat');
    expect(lines).toHaveLength(2 + 2);
  });

  it('only published reports, with no identity, description or exact place', async () => {
    const d = await reportsDataset();
    const text = toCsv(d);
    expect(d.rows).toHaveLength(2);
    expect(text).not.toContain('citizen@balligh.test');
    expect(text).not.toContain('مواطن');
    expect(text).not.toContain('وصف خاص');
    expect(text).not.toContain('31.4401234');
    // Times to the hour.
    expect(text).toContain('2026-11-10T09:00:00.000Z');
    expect(text).not.toContain('09:47');
  });

  it('each problem carries its humanitarian sector', async () => {
    const d = await reportsDataset();
    const col = d.tags.indexOf('#sector+code');
    const sub = d.tags.indexOf('#subsector+code');
    const bySub = Object.fromEntries(d.rows.map((r) => [r[sub], r[col]]));
    expect(bySub).toEqual({ SEWAGE_LEAK: 'WASH', DAMAGED_WALKWAY: 'CCCM' });
    expect(SECTOR.PEST.code).toBe('WASH');
  });

  it('areas: counts per sector, open and resolved', async () => {
    const d = await areasDataset();
    const rows = d.rows.filter((r) => r[0] === 'مخيم البريج');
    const wash = rows.find((r) => r[3] === 'WASH')!;
    const cccm = rows.find((r) => r[3] === 'CCCM')!;
    expect(wash.slice(4, 7)).toEqual([1, 1, 0]);
    expect(cccm.slice(4, 7)).toEqual([1, 0, 1]);
  });

  it('formula-looking text cannot run in a spreadsheet', () => {
    const csv = toCsv({ headers: ['a'], tags: ['#x'], rows: [['=HYPERLINK("http://evil")']] });
    expect(csv).toContain(`"'=HYPERLINK(""http://evil"")"`);
  });

  it('the page data: a preview and the totals', async () => {
    const res = await request(app).get('/api/v1/public/open-data');
    expect(res.body.reports.total).toBe(2);
    expect(res.body.reports.tags[0]).toBe('#event+id');
    expect(res.body.sectors.SEWAGE_LEAK.code).toBe('WASH');
    expect((await request(app).get('/api/v1/public/open-data/secrets.csv')).status).toBe(422);
  });
});
