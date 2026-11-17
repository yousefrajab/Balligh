/**
 * Open data in HXL, the Humanitarian Exchange Language (hxlstandard.org) used on OCHA's Humanitarian
 * Data Exchange (HDX): an ordinary CSV whose second row tags every column with a #hashtag, so other
 * organizations' tools (HXL Proxy, HDX, Excel) understand it without asking what the columns mean.
 *
 * What is published here is exactly what the public map already shows — nothing more:
 *   - published reports only (verified, in progress, fixed), never who sent them;
 *   - the rounded public position (100 m, 250 m in camps), times to the hour, after the public delay;
 *   - area figures as counts.
 *
 * Problem types are mapped to the humanitarian sectors (IASC clusters) that answer them.
 */
import { prisma } from '../db.ts';
import { csvCell } from './analytics.ts';
import { areaRisks } from './healthRisk.ts';
import { toHour } from './reports.ts';
import { getSettings } from './settings.ts';

/** IASC cluster codes: WASH = water, sanitation and hygiene; CCCM = camp coordination and camp management. */
export const SECTOR: Record<string, { code: 'WASH' | 'CCCM' | 'MULTI'; name: string }> = {
  WASTE: { code: 'WASH', name: 'Water, Sanitation and Hygiene' },
  WATER_POOLING: { code: 'WASH', name: 'Water, Sanitation and Hygiene' },
  BLOCKED_DRAIN: { code: 'WASH', name: 'Water, Sanitation and Hygiene' },
  SEWAGE_LEAK: { code: 'WASH', name: 'Water, Sanitation and Hygiene' },
  WATER_SUPPLY: { code: 'WASH', name: 'Water, Sanitation and Hygiene' },
  PEST: { code: 'WASH', name: 'Water, Sanitation and Hygiene' },
  DAMAGED_WALKWAY: { code: 'CCCM', name: 'Camp Coordination and Camp Management' },
  ELECTRICAL_HAZARD: { code: 'CCCM', name: 'Camp Coordination and Camp Management' },
};
const sectorOf = (code?: string | null) => (code && SECTOR[code]) || { code: 'MULTI' as const, name: 'Multi-sector' };
const AREA_TYPE_EN: Record<string, string> = { NEIGHBORHOOD: 'neighbourhood', CAMP: 'camp', DISPLACEMENT_SITE: 'displacement site' };
const STATUS_EN: Record<string, string> = { VERIFIED: 'verified', IN_PROGRESS: 'in progress', CLOSED: 'resolved' };

export type Dataset = { headers: string[]; tags: string[]; rows: (string | number | Date | null)[][] };

/** The CSV: a human header row, the HXL hashtag row, then the data. UTF-8 with BOM (Arabic in Excel). */
export function toCsv(d: Dataset) {
  return '﻿' + [d.headers, d.tags, ...d.rows].map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
}

const PUBLISHED = ['VERIFIED', 'IN_PROGRESS', 'CLOSED'] as const;

/** One row per published report. */
export async function reportsDataset(): Promise<Dataset> {
  const cutoff = new Date(Date.now() - (await getSettings())['privacy.publicDelayMinutes'] * 60_000);
  const rows = await prisma.report.findMany({
    where: { isPubliclyVisible: true, status: { in: [...PUBLISHED] }, createdAt: { lte: cutoff } },
    select: {
      reference: true, createdAt: true, closedAt: true, status: true, severity: true, confirmationsCount: true, publicLatitude: true, publicLongitude: true,
      category: { select: { code: true, nameAr: true, nameEn: true } },
      area: { select: { name: true, type: true, organization: { select: { name: true } } } },
    },
    orderBy: { createdAt: 'desc' },
    take: 20_000,
  });
  return {
    headers: ['Reference', 'Date reported', 'Area', 'Area type', 'Latitude (rounded: 100 m, 250 m in camps)', 'Longitude (rounded)', 'Sector code', 'Sector',
      'Problem code', 'Problem (English)', 'Problem (Arabic)', 'Severity', 'Status', 'Confirmations', 'Responsible organization', 'Date resolved'],
    tags: ['#event+id', '#date+reported', '#loc+name', '#loc+type', '#geo+lat', '#geo+lon', '#sector+code', '#sector+name',
      '#subsector+code', '#subsector+name+i_en', '#subsector+name+i_ar', '#severity', '#status', '#indicator+confirmations+num', '#org+name', '#date+resolved'],
    rows: rows.map((r) => {
      const s = sectorOf(r.category?.code);
      return [
        r.reference, toHour(r.createdAt), r.area?.name ?? null, r.area ? AREA_TYPE_EN[r.area.type] : null,
        Number(Number(r.publicLatitude).toFixed(5)), Number(Number(r.publicLongitude).toFixed(5)), s.code, s.name,
        r.category?.code ?? null, r.category?.nameEn ?? null, r.category?.nameAr ?? null, r.severity?.toLowerCase() ?? null,
        STATUS_EN[r.status] ?? r.status.toLowerCase(), r.confirmationsCount, r.area?.organization?.name ?? null, r.closedAt ? toHour(r.closedAt) : null,
      ];
    }),
  };
}

/** One row per area and sector: published reports, open and resolved, and the area's health-risk level (WASH). */
export async function areasDataset(): Promise<Dataset> {
  const cutoff = new Date(Date.now() - (await getSettings())['privacy.publicDelayMinutes'] * 60_000);
  const [areas, counts, risks] = await Promise.all([
    prisma.area.findMany({ select: { id: true, name: true, type: true, organization: { select: { name: true } } }, orderBy: { name: 'asc' } }),
    prisma.report.groupBy({
      by: ['areaId', 'categoryId', 'status'],
      where: { isPubliclyVisible: true, status: { in: [...PUBLISHED] }, createdAt: { lte: cutoff }, areaId: { not: null } },
      _count: { _all: true },
    }),
    areaRisks(),
  ]);
  const categories = await prisma.category.findMany({ select: { id: true, code: true } });
  const codeOf = new Map(categories.map((c) => [c.id, c.code]));
  const rows: Dataset['rows'] = [];
  for (const a of areas) {
    const risk = risks.find((r) => r.area.id === a.id);
    for (const sector of ['WASH', 'CCCM', 'MULTI'] as const) {
      const mine = counts.filter((c) => c.areaId === a.id && sectorOf(codeOf.get(c.categoryId ?? -1)).code === sector);
      const total = mine.reduce((n, c) => n + c._count._all, 0);
      if (!total && sector !== 'WASH') continue; // WASH always listed: it carries the health-risk level
      const resolved = mine.filter((c) => c.status === 'CLOSED').reduce((n, c) => n + c._count._all, 0);
      rows.push([
        a.name, AREA_TYPE_EN[a.type], a.organization?.name ?? null, sector, total, total - resolved, resolved,
        sector === 'WASH' ? (risk?.level ?? 'NONE').toLowerCase() : null,
        sector === 'WASH' ? risk?.score ?? 0 : null,
        sector === 'WASH' && risk?.level ? risk.hazards.map((h) => (h === 'WATERBORNE' ? 'waterborne disease' : 'vector-borne disease')).join('; ') || null : null,
      ]);
    }
  }
  return {
    headers: ['Area', 'Area type', 'Responsible organization', 'Sector', 'Published reports', 'Still open', 'Resolved', 'Health risk level (7 days)', 'Health risk score', 'Health hazards'],
    tags: ['#loc+name', '#loc+type', '#org+name', '#sector+code', '#indicator+reports+num', '#indicator+reports+open+num', '#indicator+reports+resolved+num', '#severity+health', '#indicator+risk+num', '#impact+type'],
    rows,
  };
}
