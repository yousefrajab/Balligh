import sharp from 'sharp';
import { describe, expect, it, vi } from 'vitest';
import { mockAnalysis } from '../src/services/ai.ts';
import { distanceMeters, pointInGeoJson, roundForPublic } from '../src/services/geo.ts';
import { differenceHash, hashSimilarity } from '../src/services/images.ts';
import { computePriority } from '../src/services/priority.ts';
import { DEFAULT_SETTINGS } from '../src/services/settings.ts';

describe('geo', () => {
  it('measures distances with Haversine', () => {
    // 0.001° of latitude ≈ 111 m
    expect(distanceMeters(31.5, 34.46, 31.501, 34.46)).toBeCloseTo(111.2, 0);
  });

  it('rounds public positions to about 100 m and keeps them stable', () => {
    const a = roundForPublic(31.50171, 34.46683, 100);
    const b = roundForPublic(31.50173, 34.46681, 100);
    expect(a).toEqual(b);
    expect(distanceMeters(31.50171, 34.46683, a.lat, a.lng)).toBeLessThan(100);
  });

  it('checks points inside polygons, including holes', () => {
    const square = { type: 'Polygon', coordinates: [[[34, 31], [35, 31], [35, 32], [34, 32], [34, 31]], [[34.4, 31.4], [34.6, 31.4], [34.6, 31.6], [34.4, 31.6], [34.4, 31.4]]] };
    expect(pointInGeoJson(31.2, 34.2, square)).toBe(true);
    expect(pointInGeoJson(31.5, 34.5, square)).toBe(false); // in the hole
    expect(pointInGeoJson(33, 34.5, square)).toBe(false);
  });
});

describe('priority', () => {
  const settings = DEFAULT_SETTINGS;
  const now = new Date('2026-11-07T12:00:00Z');

  it('ranks a fresh critical problem in a camp above an old minor one in a neighbourhood', () => {
    const urgent = computePriority({ severity: 'CRITICAL', categoryWeight: 1, confirmations: 10, reportedAt: now, areaType: 'CAMP', now }, settings);
    const minor = computePriority({ severity: 'LOW', categoryWeight: 0.4, confirmations: 0, reportedAt: new Date('2026-10-01'), areaType: 'NEIGHBORHOOD', now }, settings);
    expect(urgent.score).toBe(100);
    expect(urgent.level).toBe('URGENT');
    expect(minor.score).toBeLessThan(40);
    expect(minor.level).toBe('LOW');
  });

  it('follows the documented formula', () => {
    // 40×0.75 + 20×0.6 + 15×0.2 + 15×1 + 10×0.5 = 65
    const p = computePriority({ severity: 'HIGH', categoryWeight: 0.6, confirmations: 2, reportedAt: now, areaType: null, now }, settings);
    expect(p.score).toBe(65);
    expect(p.level).toBe('HIGH');
  });
});

describe('image fingerprints', () => {
  it('scores near-identical photos as similar and different photos as different', async () => {
    const gradient = Buffer.alloc(64 * 64 * 3);
    for (let i = 0; i < gradient.length; i++) gradient[i] = Math.floor((i / 3) % 64) * 4;
    const img = await sharp(gradient, { raw: { width: 64, height: 64, channels: 3 } }).png().toBuffer();
    const brighter = await sharp(img).modulate({ brightness: 1.15 }).png().toBuffer();
    const flipped = await sharp(img).flop().png().toBuffer();

    const [h1, h2, h3] = await Promise.all([differenceHash(img), differenceHash(brighter), differenceHash(flipped)]);
    expect(hashSimilarity(h1, h2)).toBeGreaterThan(0.9);
    expect(hashSimilarity(h1, h3)).toBeLessThan(0.5);
  });
});

describe('report input validation', () => {
  it('accepts "now" hours after start-up and rejects real future dates', async () => {
    const { createReportSchema } = await import('@balligh/shared');
    const base = { description: 'نفايات متراكمة قرب المدرسة', latitude: 31.5, longitude: 34.46 };
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(Date.now() + 2 * 3600_000)); // the server has been running for 2 hours
    expect(createReportSchema.safeParse({ ...base, observedAt: new Date().toISOString() }).success).toBe(true);
    const future = createReportSchema.safeParse({ ...base, observedAt: new Date(Date.now() + 3600_000).toISOString() });
    expect(future.success).toBe(false);
    vi.useRealTimers();
  });
});

describe('mock analysis', () => {
  const categories = [
    { code: 'WASTE', nameAr: 'تراكم النفايات', nameEn: 'Waste' },
    { code: 'ELECTRICAL_HAZARD', nameAr: 'خطر كهربائي', nameEn: 'Electrical' },
    { code: 'OTHER', nameAr: 'أخرى', nameEn: 'Other' },
  ];
  it('is deterministic and keyword based', () => {
    const a = mockAnalysis({ method: 'TEXT', images: [], description: 'أسلاك كهرباء مكشوفة على الأرض', categories });
    expect(a.category).toBe('ELECTRICAL_HAZARD');
    expect(a.severity).toBe('HIGH');
    expect(mockAnalysis({ method: 'TEXT', images: [], description: 'شيء غريب', categories }).category).toBe('OTHER');
  });
});
