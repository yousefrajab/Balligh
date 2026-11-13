import { z } from 'zod';
import { prisma } from '../db.ts';
import type { Prisma, ReportStatus } from '../generated/prisma/client.ts';

/**
 * Statistics for the public page, organization reports and the admin analytics (SPEC pages 6, 32, 40).
 * One query fetches the reports in scope and range; everything else is computed here, so the same
 * numbers come out of every page and the CSV export.
 */

export type Range = { from: Date; to: Date };

/**
 * A plain date ("2026-11-07") means that local day: "from" starts at its first moment and "to" ends at
 * its last. (JavaScript would read it as UTC midnight, which in Gaza is 02:00 and loses the evening.)
 */
const day = (edge: 'start' | 'end') => z.union([
  z.string().regex(/^\d{4}-\d{2}-\d{2}$/).transform((s) => {
    const [y, m, d] = s.split('-').map(Number);
    return edge === 'start' ? new Date(y, m - 1, d, 0, 0, 0, 0) : new Date(y, m - 1, d, 23, 59, 59, 999);
  }),
  z.coerce.date(),
]).optional();

export const rangeQuery = z.object({ from: day('start'), to: day('end') })
  .refine((q) => !q.from || !q.to || q.from <= q.to, 'validation.dateOrder');

export type Bucket = 'day' | 'week' | 'month';

const DAY = 86_400_000;
const OPEN: ReportStatus[] = ['NEW', 'UNDER_REVIEW'];
const PUBLISHED: ReportStatus[] = ['VERIFIED', 'IN_PROGRESS', 'CLOSED'];

/** Defaults to the last 90 days (whole days). */
export function parseRange(from?: Date, to?: Date): Range {
  const end = to ?? new Date();
  let start = from;
  if (!start) {
    start = new Date(end.getTime() - 89 * DAY);
    start.setHours(0, 0, 0, 0);
  }
  return { from: start, to: end };
}

export function bucketFor(range: Range): Bucket {
  const days = (range.to.getTime() - range.from.getTime()) / DAY;
  return days <= 45 ? 'day' : days <= 200 ? 'week' : 'month';
}

/** Start of the bucket containing `d` (weeks start on Saturday, as in the region). */
export function bucketStart(d: Date, bucket: Bucket) {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  if (bucket === 'week') x.setDate(x.getDate() - ((x.getDay() + 1) % 7));
  if (bucket === 'month') x.setDate(1);
  return x;
}

function nextBucket(d: Date, bucket: Bucket) {
  const x = new Date(d);
  if (bucket === 'day') x.setDate(x.getDate() + 1);
  else if (bucket === 'week') x.setDate(x.getDate() + 7);
  else x.setMonth(x.getMonth() + 1);
  return x;
}

const key = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export function percentile(values: number[], p: number) {
  if (!values.length) return null;
  const s = [...values].sort((a, b) => a - b);
  const i = (s.length - 1) * p;
  const lo = Math.floor(i);
  const hi = Math.ceil(i);
  return Math.round((s[lo] + (s[hi] - s[lo]) * (i - lo)) * 10) / 10;
}

const ratio = (a: number, b: number) => (b ? Math.round((a / b) * 1000) / 10 : null);

export async function analytics(scope: Prisma.ReportWhereInput, range: Range, opts: { ai?: boolean; reviewers?: boolean } = {}) {
  const reports = await prisma.report.findMany({
    where: { AND: [scope, { createdAt: { gte: range.from, lte: range.to } }] },
    select: {
      id: true, status: true, severity: true, createdAt: true, reviewedAt: true, closedAt: true, confirmationsCount: true, aiStatus: true,
      category: { select: { id: true, code: true, nameAr: true, nameEn: true, color: true } },
      area: { select: { id: true, name: true, type: true, organization: { select: { id: true, name: true } } } },
    },
  });

  const count = (s: ReportStatus[]) => reports.filter((r) => s.includes(r.status)).length;
  const hoursToReview = reports.filter((r) => r.reviewedAt).map((r) => (r.reviewedAt!.getTime() - r.createdAt.getTime()) / 3_600_000);
  const hoursToClose = reports.filter((r) => r.closedAt).map((r) => (r.closedAt!.getTime() - r.createdAt.getTime()) / 3_600_000);

  // Received vs reviewed per bucket (one unit, one axis): the gap between the lines is the backlog growing.
  const bucket = bucketFor(range);
  const series: { start: string; received: number; reviewed: number }[] = [];
  const index = new Map<string, number>();
  for (let d = bucketStart(range.from, bucket); d <= range.to; d = nextBucket(d, bucket)) {
    index.set(key(d), series.length);
    series.push({ start: key(d), received: 0, reviewed: 0 });
  }
  for (const r of reports) {
    const i = index.get(key(bucketStart(r.createdAt, bucket)));
    if (i !== undefined) series[i].received++;
    if (r.reviewedAt && r.reviewedAt <= range.to) {
      const j = index.get(key(bucketStart(r.reviewedAt, bucket)));
      if (j !== undefined) series[j].reviewed++;
    }
  }

  const byCategory = new Map<string, { code: string; nameAr: string; nameEn: string | null; color: string; count: number; open: number; closed: number }>();
  for (const r of reports) {
    const c = r.category ?? { code: 'UNCLASSIFIED', nameAr: 'بانتظار التصنيف', nameEn: 'Awaiting classification', color: '#94a3b8' };
    const row = byCategory.get(c.code) ?? { code: c.code, nameAr: c.nameAr, nameEn: c.nameEn, color: c.color, count: 0, open: 0, closed: 0 };
    row.count++;
    if (OPEN.includes(r.status)) row.open++;
    if (r.status === 'CLOSED') row.closed++;
    byCategory.set(c.code, row);
  }

  const byArea = new Map<number, { id: number | null; name: string; type: string | null; organization: string | null; count: number; open: number; hours: number[] }>();
  for (const r of reports) {
    const id = r.area?.id ?? 0;
    const row = byArea.get(id) ?? { id: r.area?.id ?? null, name: r.area?.name ?? 'خارج المناطق المعرّفة', type: r.area?.type ?? null, organization: r.area?.organization?.name ?? null, count: 0, open: 0, hours: [] };
    row.count++;
    if (OPEN.includes(r.status)) row.open++;
    if (r.reviewedAt) row.hours.push((r.reviewedAt.getTime() - r.createdAt.getTime()) / 3_600_000);
    byArea.set(id, row);
  }

  const result = {
    range: { from: range.from, to: range.to, bucket },
    totals: {
      received: reports.length,
      open: count(OPEN),
      published: count(PUBLISHED),
      closed: count(['CLOSED']),
      rejected: count(['REJECTED']),
      duplicates: count(['DUPLICATE']),
      confirmations: reports.reduce((a, r) => a + r.confirmationsCount, 0),
    },
    rates: {
      reviewedShare: ratio(reports.filter((r) => r.reviewedAt).length, reports.length),
      rejectedShare: ratio(count(['REJECTED']), reports.length),
      closedOfPublished: ratio(count(['CLOSED']), count(PUBLISHED)),
    },
    timing: {
      medianHoursToReview: percentile(hoursToReview, 0.5),
      p90HoursToReview: percentile(hoursToReview, 0.9),
      medianHoursToClose: percentile(hoursToClose, 0.5),
    },
    series,
    byStatus: Object.fromEntries((['NEW', 'UNDER_REVIEW', 'VERIFIED', 'IN_PROGRESS', 'CLOSED', 'REJECTED', 'DUPLICATE'] as ReportStatus[]).map((s) => [s, count([s])])),
    bySeverity: Object.fromEntries((['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'] as const).map((s) => [s, reports.filter((r) => r.severity === s).length])),
    byCategory: [...byCategory.values()].sort((a, b) => b.count - a.count),
    byArea: [...byArea.values()]
      .map(({ hours, ...a }) => ({ ...a, medianHoursToReview: percentile(hours, 0.5) }))
      .sort((a, b) => b.count - a.count),
    ai: undefined as undefined | Awaited<ReturnType<typeof aiQuality>>,
    reviewers: undefined as undefined | { name: string; actions: number; verified: number; rejected: number }[],
    satisfaction: { answers: 0, confirmedFixed: 0, reopened: 0, avgRating: null as number | null },
  };

  // Closing the loop: what reporters said after their report was closed (in this period).
  const answers = await prisma.reportFeedback.findMany({
    where: { createdAt: { gte: range.from, lte: range.to }, report: scope },
    select: { resolved: true, rating: true },
  });
  const ratings = answers.map((f) => f.rating).filter((r): r is number => r !== null);
  result.satisfaction = {
    answers: answers.length,
    confirmedFixed: answers.filter((f) => f.resolved).length,
    reopened: answers.filter((f) => !f.resolved).length,
    avgRating: ratings.length ? Math.round((ratings.reduce((x, y) => x + y, 0) / ratings.length) * 10) / 10 : null,
  };

  if (opts.ai) result.ai = await aiQuality(reports.map((r) => r.id), new Map(reports.map((r) => [r.id, r])));
  if (opts.reviewers) result.reviewers = await reviewerActivity(scope, range);
  return result;
}

/**
 * How well the AI's first suggestion matched what reviewers finally decided — a live counterpart to the
 * research experiment (phase 6). Only reports a reviewer has checked (verified/closed) count as ground truth.
 */
async function aiQuality(ids: number[], reports: Map<number, { status: ReportStatus; category: { code: string; nameAr: string } | null }>) {
  const analyses = await prisma.aiAnalysis.findMany({
    where: { reportId: { in: ids } },
    select: { reportId: true, status: true, categoryCode: true, confidence: true, latencyMs: true, createdAt: true },
    orderBy: { createdAt: 'asc' },
  });
  const names = new Map((await prisma.category.findMany({ select: { code: true, nameAr: true } })).map((c) => [c.code, c.nameAr]));
  names.set('NOT_A_PROBLEM', 'ليست مشكلة');
  const first = new Map<number, (typeof analyses)[number]>();
  for (const a of analyses) if (!first.has(a.reportId)) first.set(a.reportId, a);

  const done = analyses.filter((a) => a.status === 'DONE');
  let checked = 0;
  let agreed = 0;
  const mistakes = new Map<string, number>();
  for (const [reportId, a] of first) {
    const r = reports.get(reportId);
    if (!r || !PUBLISHED.includes(r.status) || a.status !== 'DONE' || !r.category) continue;
    checked++;
    if (a.categoryCode === r.category.code) agreed++;
    else mistakes.set(`${a.categoryCode}→${r.category.code}`, (mistakes.get(`${a.categoryCode}→${r.category.code}`) ?? 0) + 1);
  }
  const latencies = done.map((a) => a.latencyMs ?? 0).filter((x) => x > 0);
  return {
    analyses: analyses.length,
    failed: analyses.filter((a) => a.status === 'FAILED').length,
    failureRate: ratio(analyses.filter((a) => a.status === 'FAILED').length, analyses.length),
    avgConfidence: done.length ? Math.round((done.reduce((s, a) => s + (a.confidence ?? 0), 0) / done.length) * 100) / 100 : null,
    medianLatencyMs: percentile(latencies, 0.5),
    checkedByReviewers: checked,
    agreementRate: ratio(agreed, checked),
    topMistakes: [...mistakes.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([pair, n]) => {
      const [from, to] = pair.split('→');
      return { from, to, fromName: names.get(from) ?? from, toName: names.get(to) ?? to, count: n };
    }),
  };
}

async function reviewerActivity(scope: Prisma.ReportWhereInput, range: Range) {
  const rows = await prisma.reportStatusHistory.findMany({
    where: { fromStatus: { not: null }, userId: { not: null }, createdAt: { gte: range.from, lte: range.to }, report: scope },
    select: { toStatus: true, user: { select: { id: true, name: true } } },
  });
  const by = new Map<number, { name: string; actions: number; verified: number; rejected: number }>();
  for (const r of rows) {
    const row = by.get(r.user!.id) ?? { name: r.user!.name, actions: 0, verified: 0, rejected: 0 };
    row.actions++;
    if (r.toStatus === 'VERIFIED') row.verified++;
    if (r.toStatus === 'REJECTED') row.rejected++;
    by.set(r.user!.id, row);
  }
  return [...by.values()].sort((a, b) => b.actions - a.actions);
}

// ───────────────────────── CSV export ─────────────────────────

const STATUS_AR: Record<ReportStatus, string> = { NEW: 'جديد', UNDER_REVIEW: 'قيد المراجعة', VERIFIED: 'موثّق', IN_PROGRESS: 'قيد المعالجة', CLOSED: 'مغلق', REJECTED: 'مرفوض', DUPLICATE: 'مكرر' };
const SEVERITY_AR = { LOW: 'منخفضة', MEDIUM: 'متوسطة', HIGH: 'عالية', CRITICAL: 'حرجة' } as const;
const AREA_AR = { NEIGHBORHOOD: 'حي', CAMP: 'مخيم', DISPLACEMENT_SITE: 'موقع نزوح' } as const;
const PRIORITY_AR = { LOW: 'منخفضة', MEDIUM: 'متوسطة', HIGH: 'عالية', URGENT: 'عاجلة' } as const;

/** Spreadsheet-safe cell: quoted, and formula-looking text neutralised (CSV injection). */
export function csvCell(v: unknown) {
  if (v === null || v === undefined) return '';
  if (typeof v === 'number') return String(v);
  let s = v instanceof Date ? v.toISOString() : String(v);
  const risky = /^[=+\-@\t\r]/.test(s);
  if (risky) s = `'${s}`;
  return risky || /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/**
 * Reports as CSV (UTF-8 with BOM so Excel shows Arabic). No reporter identity is exported:
 * staff see exact positions, but personal data stays in the app.
 */
export async function reportsCsv(scope: Prisma.ReportWhereInput, range: Range) {
  const rows = await prisma.report.findMany({
    where: { AND: [scope, { createdAt: { gte: range.from, lte: range.to } }] },
    orderBy: { createdAt: 'asc' },
    select: {
      reference: true, createdAt: true, observedAt: true, status: true, severity: true, priorityScore: true, priorityLevel: true,
      summary: true, description: true, latitude: true, longitude: true, confirmationsCount: true, reviewedAt: true, closedAt: true, closeReason: true,
      category: { select: { nameAr: true, code: true } },
      area: { select: { name: true, type: true, organization: { select: { name: true } } } },
    },
  });
  const header = ['الرقم', 'تاريخ الإرسال', 'تاريخ الملاحظة', 'الحالة', 'الفئة', 'رمز الفئة', 'الخطورة', 'الأولوية', 'درجة الأولوية',
    'المنطقة', 'نوع المنطقة', 'المنظمة', 'خط العرض', 'خط الطول', 'التأكيدات', 'تاريخ المراجعة', 'تاريخ الإغلاق', 'سبب الإغلاق/الرفض', 'الملخص'];
  const lines = rows.map((r) => [
    r.reference, r.createdAt, r.observedAt, STATUS_AR[r.status], r.category?.nameAr, r.category?.code,
    r.severity ? SEVERITY_AR[r.severity] : '', PRIORITY_AR[r.priorityLevel], r.priorityScore,
    r.area?.name, r.area ? AREA_AR[r.area.type] : '', r.area?.organization?.name,
    Number(r.latitude).toFixed(6), Number(r.longitude).toFixed(6), r.confirmationsCount, r.reviewedAt, r.closedAt, r.closeReason,
    r.summary ?? r.description.slice(0, 200),
  ].map(csvCell).join(','));
  return { csv: `﻿${[header.join(','), ...lines].join('\r\n')}\r\n`, count: rows.length };
}
