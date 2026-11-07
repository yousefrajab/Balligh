import type { AreaInput } from '@balligh/shared';
import { prisma } from '../db.ts';
import { HttpError } from '../lib/errors.ts';
import { findArea, recomputePriority } from './reports.ts';

type Ring = [number, number][]; // [lng, lat]
export type Box = { minLat: number; maxLat: number; minLng: number; maxLng: number };

export function ringBounds(ring: Ring): Box {
  const lats = ring.map((p) => p[1]);
  const lngs = ring.map((p) => p[0]);
  return { minLat: Math.min(...lats), maxLat: Math.max(...lats), minLng: Math.min(...lngs), maxLng: Math.max(...lngs) };
}

/** Do segments p1-p2 and p3-p4 cross (sharing an endpoint does not count)? */
function segmentsCross(p1: number[], p2: number[], p3: number[], p4: number[]) {
  const d = (a: number[], b: number[], c: number[]) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  const d1 = d(p3, p4, p1), d2 = d(p3, p4, p2), d3 = d(p1, p2, p3), d4 = d(p1, p2, p4);
  return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0));
}

/** A drawn outline that crosses itself (a "bow tie") cannot tell inside from outside reliably. */
export function selfIntersects(ring: Ring) {
  const n = ring.length - 1; // last point repeats the first
  for (let i = 0; i < n; i++) {
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue; // neighbours through the closing point
      if (segmentsCross(ring[i], ring[i + 1], ring[j], ring[j + 1])) return true;
    }
  }
  return false;
}

/** Rough area in km² (equirectangular), to reject accidental giant or tiny shapes. */
export function areaKm2(ring: Ring) {
  const lat0 = (ring.reduce((a, p) => a + p[1], 0) / ring.length) * (Math.PI / 180);
  const kx = 111.32 * Math.cos(lat0);
  const ky = 110.57;
  let sum = 0;
  for (let i = 0; i < ring.length - 1; i++) sum += ring[i][0] * kx * ring[i + 1][1] * ky - ring[i + 1][0] * kx * ring[i][1] * ky;
  return Math.abs(sum) / 2;
}

export function checkPolygon(polygon: AreaInput['polygon']) {
  const ring = polygon.coordinates[0] as Ring;
  if (selfIntersects(ring)) throw HttpError.badRequest('areas.selfIntersecting');
  const km2 = areaKm2(ring);
  if (km2 < 0.0005 || km2 > 500) throw HttpError.badRequest('areas.badSize');
  return ringBounds(ring);
}

/**
 * After an area is drawn, moved or deleted, reports inside the affected rectangles may belong to a
 * different area (and so a different organization and location weight). Re-checks them and fixes priority.
 */
export async function reassignReports(boxes: Box[]) {
  if (!boxes.length) return 0;
  const reports = await prisma.report.findMany({
    where: { OR: boxes.map((b) => ({ latitude: { gte: b.minLat, lte: b.maxLat }, longitude: { gte: b.minLng, lte: b.maxLng } })) },
    select: { id: true, latitude: true, longitude: true, areaId: true },
  });
  let changed = 0;
  for (const r of reports) {
    const area = await findArea(Number(r.latitude), Number(r.longitude));
    if ((area?.id ?? null) === r.areaId) continue;
    await prisma.report.update({ where: { id: r.id }, data: { areaId: area?.id ?? null } });
    await recomputePriority(r.id);
    changed++;
  }
  return changed;
}

export const boxOf = (a: { minLat: unknown; maxLat: unknown; minLng: unknown; maxLng: unknown }): Box =>
  ({ minLat: Number(a.minLat), maxLat: Number(a.maxLat), minLng: Number(a.minLng), maxLng: Number(a.maxLng) });
