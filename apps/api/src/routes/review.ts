import { PRIORITY_LEVELS, priorityLevel, REPORT_STATUSES, SEVERITIES } from '@balligh/shared';
import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../db.ts';
import type { Prisma } from '../generated/prisma/client.ts';
import { audit } from '../lib/audit.ts';
import { requireReviewer, type SessionUser } from '../lib/auth.ts';
import { HttpError } from '../lib/errors.ts';
import { notify } from '../services/notifications.ts';
import { findNearbyOpen, ownerView, recomputePriority, reportInclude } from '../services/reports.ts';
import { canTransition, REASON_REQUIRED, reviewScope, shouldPublish, TRANSITIONS } from '../services/review.ts';

/** Reviewer workspace (SPEC pages 24–28). Every query is limited to the reviewer's scope. */
export const reviewRouter = Router();
reviewRouter.use(requireReviewer);

const idParam = z.coerce.number().int().positive();

async function loadInScope(id: number, user: SessionUser) {
  const report = await prisma.report.findFirst({ where: { AND: [{ id }, reviewScope(user)] }, include: reportInclude });
  if (!report) throw HttpError.notFound('reports.notFound');
  return report;
}

const listQuery = z.object({
  status: z.enum(REPORT_STATUSES).optional(),
  open: z.coerce.boolean().optional(), // NEW + UNDER_REVIEW
  category: z.string().max(40).optional(),
  areaId: z.coerce.number().int().optional(),
  priority: z.enum(PRIORITY_LEVELS).optional(),
  aiFailed: z.coerce.boolean().optional(),
  search: z.string().trim().max(100).optional(),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
  sort: z.enum(['priority', 'newest', 'oldest']).default('priority'),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

// ───────── Queue ─────────
reviewRouter.get('/reports', async (req, res) => {
  const q = listQuery.parse(req.query);
  const scope = reviewScope(req.user!);
  const filters: Prisma.ReportWhereInput[] = [scope];
  if (q.status) filters.push({ status: q.status });
  else if (q.open) filters.push({ status: { in: ['NEW', 'UNDER_REVIEW'] } });
  if (q.category) filters.push({ category: { code: q.category } });
  if (q.areaId) filters.push({ areaId: q.areaId });
  if (q.priority) filters.push({ priorityLevel: q.priority });
  if (q.aiFailed) filters.push({ aiStatus: 'FAILED' });
  if (q.from || q.to) filters.push({ createdAt: { ...(q.from ? { gte: q.from } : {}), ...(q.to ? { lte: q.to } : {}) } });
  if (q.search) {
    filters.push({ OR: [{ reference: { contains: q.search } }, { description: { contains: q.search } }, { summary: { contains: q.search } }] });
  }
  const where: Prisma.ReportWhereInput = { AND: filters };
  const orderBy: Prisma.ReportOrderByWithRelationInput[] =
    q.sort === 'priority' ? [{ priorityScore: 'desc' }, { createdAt: 'asc' }] : [{ createdAt: q.sort === 'newest' ? 'desc' : 'asc' }];

  const [total, rows, counts] = await Promise.all([
    prisma.report.count({ where }),
    prisma.report.findMany({ where, include: { ...reportInclude, author: { select: { name: true } } }, orderBy, skip: (q.page - 1) * q.pageSize, take: q.pageSize }),
    prisma.report.groupBy({ by: ['status'], where: scope, _count: true }),
  ]);
  res.json({
    reports: rows.map((r) => ({ ...ownerView(r), authorName: r.author?.name ?? null })),
    total, page: q.page, pageSize: q.pageSize,
    countsByStatus: Object.fromEntries(counts.map((c) => [c.status, c._count])),
  });
});

// ───────── Numbers for the reviewer dashboard ─────────
reviewRouter.get('/stats', async (req, res) => {
  const scope = reviewScope(req.user!);
  const dayStart = new Date(new Date().setHours(0, 0, 0, 0));
  const [byStatus, urgent, today, reviewed, mine] = await Promise.all([
    prisma.report.groupBy({ by: ['status'], where: scope, _count: true }),
    prisma.report.count({ where: { AND: [scope, { status: { in: ['NEW', 'UNDER_REVIEW'] } }, { priorityLevel: { in: ['HIGH', 'URGENT'] } }] } }),
    prisma.report.count({ where: { AND: [scope, { createdAt: { gte: dayStart } }] } }),
    prisma.report.findMany({ where: { AND: [scope, { reviewedAt: { not: null } }] }, select: { createdAt: true, reviewedAt: true }, orderBy: { reviewedAt: 'desc' }, take: 200 }),
    prisma.reportStatusHistory.count({ where: { userId: req.user!.id, createdAt: { gte: dayStart }, fromStatus: { not: null } } }),
  ]);
  const hours = reviewed.map((r) => (r.reviewedAt!.getTime() - r.createdAt.getTime()) / 3_600_000);
  res.json({
    countsByStatus: Object.fromEntries(byStatus.map((c) => [c.status, c._count])),
    urgentOpen: urgent,
    newToday: today,
    myActionsToday: mine,
    avgHoursToReview: hours.length ? Math.round((hours.reduce((a, b) => a + b, 0) / hours.length) * 10) / 10 : null,
  });
});

// ───────── One report, everything a reviewer needs ─────────
reviewRouter.get('/reports/:id', async (req, res) => {
  const report = await loadInScope(idParam.parse(req.params.id), req.user!);
  const [author, analyses, history, notes, nearby] = await Promise.all([
    report.authorId ? prisma.user.findUnique({ where: { id: report.authorId }, select: { id: true, name: true, email: true, phone: true, createdAt: true, _count: { select: { reports: true } } } }) : null,
    prisma.aiAnalysis.findMany({ where: { reportId: report.id }, orderBy: { createdAt: 'desc' } }),
    prisma.reportStatusHistory.findMany({ where: { reportId: report.id }, orderBy: { createdAt: 'asc' }, include: { user: { select: { name: true } } } }),
    prisma.reportNote.findMany({ where: { reportId: report.id }, orderBy: { createdAt: 'asc' }, include: { user: { select: { name: true } } } }),
    findNearbyOpen(Number(report.latitude), Number(report.longitude), { excludeId: report.id }),
  ]);
  res.json({
    report: { ...ownerView(report), reviewedAt: report.reviewedAt, closedAt: report.closedAt, priorityOverride: report.priorityOverride, isPubliclyVisible: report.isPubliclyVisible },
    author: author ? { ...author, reportsCount: author._count.reports } : null,
    analyses: analyses.map(({ rawResponse: _raw, ...a }) => a),
    history: history.map((h) => ({ fromStatus: h.fromStatus, toStatus: h.toStatus, reason: h.reason, createdAt: h.createdAt, by: h.user?.name ?? null })),
    notes: notes.map((n) => ({ id: n.id, body: n.body, createdAt: n.createdAt, by: n.user?.name ?? null, mine: n.userId === req.user!.id })),
    nearby: nearby.slice(0, 8).map(({ report: r, distance }) => ({
      id: r.id, reference: r.reference, status: r.status, category: r.category, summary: r.summary ?? r.description.slice(0, 120),
      latitude: Number(r.latitude), longitude: Number(r.longitude),
      distanceMeters: Math.round(distance), createdAt: r.createdAt, thumbUrl: r.images[0] ? `/uploads/${r.images[0].thumbPath}` : null,
    })),
    allowedTransitions: TRANSITIONS[report.status],
  });
});

// ───────── Change status ─────────
reviewRouter.post('/reports/:id/status', async (req, res) => {
  const id = idParam.parse(req.params.id);
  const { status, reason } = z.object({
    status: z.enum(REPORT_STATUSES).exclude(['DUPLICATE']),
    reason: z.string().trim().max(500).optional(),
  }).parse(req.body);
  const report = await loadInScope(id, req.user!);

  if (!canTransition(report.status, status)) throw HttpError.conflict('review.invalidTransition');
  if (REASON_REQUIRED.includes(status) && !reason) throw HttpError.badRequest('review.reasonRequired');

  const now = new Date();
  await prisma.$transaction([
    prisma.report.update({
      where: { id },
      data: {
        status,
        isPubliclyVisible: shouldPublish(status),
        reviewedAt: report.reviewedAt ?? (status !== 'NEW' ? now : null),
        closedAt: status === 'CLOSED' ? now : status === 'VERIFIED' ? null : report.closedAt,
        closeReason: status === 'CLOSED' || status === 'REJECTED' ? reason ?? null : null,
      },
    }),
    prisma.reportStatusHistory.create({ data: { reportId: id, fromStatus: report.status, toStatus: status, userId: req.user!.id, reason: reason ?? null } }),
  ]);
  await audit(req, 'report.status', 'Report', id, { status: report.status }, { status, reason });
  await notify(report.authorId, 'report.statusChanged', { reportId: id, reference: report.reference, from: report.status, to: status, reason: reason ?? null });

  const full = await prisma.report.findUniqueOrThrow({ where: { id }, include: reportInclude });
  res.json({ report: ownerView(full) });
});

// ───────── Correct category / severity, or set priority by hand ─────────
reviewRouter.patch('/reports/:id', async (req, res) => {
  const id = idParam.parse(req.params.id);
  const input = z.object({
    categoryCode: z.string().max(40).optional(),
    severity: z.enum(SEVERITIES).optional(),
    priority: z.object({ score: z.number().int().min(0).max(100), reason: z.string().trim().min(3).max(300) }).nullable().optional(),
  }).parse(req.body);
  const report = await loadInScope(id, req.user!);
  const data: Prisma.ReportUpdateInput = {};

  if (input.categoryCode && input.categoryCode !== report.category?.code) {
    const category = await prisma.category.findFirst({ where: { code: input.categoryCode, isActive: true } });
    if (!category) throw HttpError.badRequest('reports.unknownCategory');
    data.category = { connect: { id: category.id } };
  }
  if (input.severity) data.severity = input.severity;
  if (input.priority === null) data.priorityOverride = false;
  if (input.priority) {
    data.priorityOverride = true;
    data.priorityScore = input.priority.score;
    data.priorityLevel = priorityLevel(input.priority.score);
  }
  await prisma.report.update({ where: { id }, data });
  if (input.priority === null || (!input.priority && (input.categoryCode || input.severity))) await recomputePriority(id);

  const after = await prisma.report.findUniqueOrThrow({ where: { id }, include: reportInclude });
  await audit(req, 'report.edit', 'Report', id,
    { category: report.category?.code, severity: report.severity, priority: report.priorityScore },
    { category: after.category?.code, severity: after.severity, priority: after.priorityScore, reason: input.priority?.reason });
  if (data.category) await notify(report.authorId, 'report.categoryChanged', { reportId: id, reference: report.reference, category: after.category?.nameAr });
  res.json({ report: ownerView(after) });
});

// ───────── Internal notes ─────────
reviewRouter.post('/reports/:id/notes', async (req, res) => {
  const id = idParam.parse(req.params.id);
  const { body } = z.object({ body: z.string().trim().min(2, 'validation.required').max(2000) }).parse(req.body);
  await loadInScope(id, req.user!);
  const note = await prisma.reportNote.create({ data: { reportId: id, userId: req.user!.id, body }, include: { user: { select: { name: true } } } });
  res.status(201).json({ note: { id: note.id, body: note.body, createdAt: note.createdAt, by: note.user?.name ?? null, mine: true } });
});

reviewRouter.delete('/notes/:noteId', async (req, res) => {
  const note = await prisma.reportNote.findUnique({ where: { id: idParam.parse(req.params.noteId) } });
  if (!note || note.userId !== req.user!.id) throw HttpError.notFound();
  await prisma.reportNote.delete({ where: { id: note.id } });
  res.status(204).end();
});

// ───────── Areas a reviewer can filter by ─────────
reviewRouter.get('/areas', async (req, res) => {
  const user = req.user!;
  const areas = await prisma.area.findMany({
    where: user.role === 'ADMIN' ? {} : { organizationId: { in: user.memberships.map((m) => m.organizationId) } },
    select: { id: true, name: true, type: true },
    orderBy: { name: 'asc' },
  });
  res.json({ areas });
});
