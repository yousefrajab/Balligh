import { PRIORITY_LEVELS, priorityLevel, REPORT_STATUSES, SEVERITIES } from '@balligh/shared';
import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../db.ts';
import type { Prisma } from '../generated/prisma/client.ts';
import { audit } from '../lib/audit.ts';
import { requireReviewer, type SessionUser } from '../lib/auth.ts';
import { HttpError } from '../lib/errors.ts';
import { systemMessage } from '../services/chat.ts';
import { notify } from '../services/notifications.ts';
import { findNearbyOpen, ownerView, recomputePriority, reportInclude } from '../services/reports.ts';
import { actionScope, canTransition, REASON_REQUIRED, reviewScope, shouldPublish, TRANSITIONS } from '../services/review.ts';
import { addResolutionImages, removeResolutionImage } from '../services/resolution.ts';
import { uploadImages } from '../lib/upload.ts';

/** Reviewer workspace (SPEC pages 24–28). Every query is limited to the reviewer's scope. */
export const reviewRouter = Router();
reviewRouter.use(requireReviewer);

const idParam = z.coerce.number().int().positive();
const STATUS_LABEL: Record<string, string> = { NEW: 'جديد', UNDER_REVIEW: 'قيد المراجعة', VERIFIED: 'موثّق', IN_PROGRESS: 'قيد المعالجة', CLOSED: 'مغلق', REJECTED: 'مرفوض', DUPLICATE: 'مكرر' };

/** A report the user may see (or, with `act`, act on — see actionScope). */
async function loadInScope(id: number, user: SessionUser, act = false) {
  const scope = act ? actionScope(user) : reviewScope(user);
  if (!scope) throw HttpError.forbidden('review.adminOversight');
  const report = await prisma.report.findFirst({ where: { AND: [{ id }, scope] }, include: reportInclude });
  if (!report) throw HttpError.notFound(act && (await prisma.report.count({ where: { AND: [{ id }, reviewScope(user)] } })) ? 'review.notYourTeam' : 'reports.notFound');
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
  const [byStatus, urgent, today, reviewed, mine, duplicates] = await Promise.all([
    prisma.report.groupBy({ by: ['status'], where: scope, _count: true }),
    prisma.report.count({ where: { AND: [scope, { status: { in: ['NEW', 'UNDER_REVIEW'] } }, { priorityLevel: { in: ['HIGH', 'URGENT'] } }] } }),
    prisma.report.count({ where: { AND: [scope, { createdAt: { gte: dayStart } }] } }),
    prisma.report.findMany({ where: { AND: [scope, { reviewedAt: { not: null } }] }, select: { createdAt: true, reviewedAt: true }, orderBy: { reviewedAt: 'desc' }, take: 200 }),
    prisma.reportStatusHistory.count({ where: { userId: req.user!.id, createdAt: { gte: dayStart }, fromStatus: { not: null } } }),
    prisma.duplicateCandidate.count({ where: { AND: [pairScope(req.user!), { decision: 'PENDING' }] } }),
  ]);
  const hours = reviewed.map((r) => (r.reviewedAt!.getTime() - r.createdAt.getTime()) / 3_600_000);
  const avg = (xs: number[]) => (xs.length ? Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * 10) / 10 : null);

  // The whole cycle, for the team's dashboard: how fast problems get fixed, how the reporters judge it,
  // where the open ones are, what is waiting longest, and the weekly flow in and out.
  const weekStart = new Date(dayStart.getTime() - 6 * 86_400_000);
  const weeks = 8;
  const trendStart = new Date(dayStart.getTime() - (weeks * 7 - 1) * 86_400_000);
  const [closed, ratings, oldest, openByArea, myWeek, myResolved, recent, received, healthOpen] = await Promise.all([
    prisma.report.findMany({ where: { AND: [scope, { status: 'CLOSED' }, { closedAt: { not: null } }] }, select: { createdAt: true, closedAt: true }, orderBy: { closedAt: 'desc' }, take: 500 }),
    prisma.reportFeedback.findMany({ where: { report: scope }, select: { resolved: true, rating: true } }),
    prisma.report.findFirst({ where: { AND: [scope, { status: { in: ['NEW', 'UNDER_REVIEW'] } }] }, orderBy: { createdAt: 'asc' }, select: { id: true, reference: true, createdAt: true } }),
    prisma.report.groupBy({ by: ['areaId'], where: { AND: [scope, { status: { in: ['NEW', 'UNDER_REVIEW', 'VERIFIED', 'IN_PROGRESS'] } }] }, _count: true }),
    prisma.reportStatusHistory.count({ where: { userId: req.user!.id, createdAt: { gte: weekStart }, fromStatus: { not: null } } }),
    prisma.reportStatusHistory.count({ where: { userId: req.user!.id, toStatus: 'CLOSED' } }),
    prisma.reportStatusHistory.findMany({
      where: { fromStatus: { not: null }, report: scope }, orderBy: { createdAt: 'desc' }, take: 6,
      select: { toStatus: true, createdAt: true, user: { select: { name: true } }, report: { select: { id: true, reference: true, category: { select: { nameAr: true, nameEn: true, color: true, icon: true, code: true } } } } },
    }),
    prisma.report.findMany({ where: { AND: [scope, { createdAt: { gte: trendStart } }] }, select: { createdAt: true } }),
    req.user!.role === 'ADMIN' || req.user!.memberships.length
      ? prisma.healthAlert.count({ where: { resolvedAt: null, ...(req.user!.role === 'ADMIN' ? {} : { area: { organizationId: { in: req.user!.memberships.map((m) => m.organizationId) } } }) } })
      : Promise.resolve(0),
  ]);
  const areaNames = new Map((await prisma.area.findMany({ where: { id: { in: openByArea.map((a) => a.areaId).filter((x): x is number => x !== null) } }, select: { id: true, name: true } })).map((a) => [a.id, a.name]));
  const weekIndex = (d: Date) => Math.floor((d.getTime() - trendStart.getTime()) / (7 * 86_400_000));
  const trend = Array.from({ length: weeks }, (_, i) => ({ start: new Date(trendStart.getTime() + i * 7 * 86_400_000), received: 0, resolved: 0 }));
  for (const r of received) {
    const w = trend[weekIndex(r.createdAt)];
    if (w) w.received++;
  }
  for (const r of closed) {
    const w = r.closedAt! >= trendStart ? trend[weekIndex(r.closedAt!)] : undefined;
    if (w) w.resolved++;
  }
  const counts = Object.fromEntries(byStatus.map((c) => [c.status, c._count])) as Record<string, number>;
  const accepted = (counts.VERIFIED ?? 0) + (counts.IN_PROGRESS ?? 0) + (counts.CLOSED ?? 0);
  const rated = ratings.filter((f) => f.resolved && f.rating);

  res.json({
    countsByStatus: counts,
    urgentOpen: urgent,
    newToday: today,
    myActionsToday: mine,
    myActionsWeek: myWeek,
    myResolved,
    pendingDuplicates: duplicates,
    openHealthAlerts: healthOpen,
    avgHoursToReview: avg(hours),
    avgHoursToResolve: avg(closed.map((r) => (r.closedAt!.getTime() - r.createdAt.getTime()) / 3_600_000)),
    resolutionRate: accepted ? Math.round(((counts.CLOSED ?? 0) / accepted) * 100) : null,
    satisfaction: { average: rated.length ? Math.round((rated.reduce((a, f) => a + f.rating!, 0) / rated.length) * 10) / 10 : null, ratings: rated.length, reopened: ratings.filter((f) => !f.resolved).length },
    oldestWaiting: oldest,
    openByArea: openByArea.map((a) => ({ areaId: a.areaId, name: a.areaId ? areaNames.get(a.areaId) ?? '—' : null, count: a._count })).sort((x, y) => y.count - x.count),
    // Charts take the week's first day as YYYY-MM-DD (local), like the analytics series.
    trend: trend.map((w) => ({ ...w, start: `${w.start.getFullYear()}-${String(w.start.getMonth() + 1).padStart(2, '0')}-${String(w.start.getDate()).padStart(2, '0')}` })),
    recent: recent.map((h) => ({ toStatus: h.toStatus, at: h.createdAt, by: h.user?.name ?? null, reportId: h.report.id, reference: h.report.reference, category: h.report.category })),
  });
});

// ───────── One report, everything a reviewer needs ─────────
reviewRouter.get('/reports/:id', async (req, res) => {
  const report = await loadInScope(idParam.parse(req.params.id), req.user!);
  const canAct = !!actionScope(req.user!) && (await prisma.report.count({ where: { AND: [{ id: report.id }, actionScope(req.user!)!] } })) > 0;
  const [author, analyses, history, notes, nearby, duplicateOf, duplicates, candidates] = await Promise.all([
    report.authorId ? prisma.user.findUnique({ where: { id: report.authorId }, select: { id: true, name: true, email: true, phone: true, createdAt: true, _count: { select: { reports: true } } } }) : null,
    prisma.aiAnalysis.findMany({ where: { reportId: report.id }, orderBy: { createdAt: 'desc' } }),
    prisma.reportStatusHistory.findMany({ where: { reportId: report.id }, orderBy: { createdAt: 'asc' }, include: { user: { select: { name: true } } } }),
    prisma.reportNote.findMany({ where: { reportId: report.id }, orderBy: { createdAt: 'asc' }, include: { user: { select: { name: true } } } }),
    findNearbyOpen(Number(report.latitude), Number(report.longitude), { excludeId: report.id }),
    report.duplicateOfId ? prisma.report.findUnique({ where: { id: report.duplicateOfId }, select: { id: true, reference: true, status: true } }) : null,
    prisma.report.findMany({ where: { duplicateOfId: report.id }, select: { id: true, reference: true, createdAt: true }, orderBy: { createdAt: 'asc' } }),
    prisma.duplicateCandidate.findMany({
      where: { decision: 'PENDING', OR: [{ reportId: report.id }, { matchId: report.id }] },
      include: { report: { select: { id: true, reference: true } }, match: { select: { id: true, reference: true } } },
      orderBy: { totalScore: 'desc' },
    }),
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
    allowedTransitions: canAct ? TRANSITIONS[report.status] : [],
    canAct,
    duplicateOf,
    duplicates,
    candidates: candidates.map((c) => {
      const other = c.reportId === report.id ? c.match : c.report;
      return { id: c.id, otherId: other.id, otherReference: other.reference, totalScore: c.totalScore };
    }),
  });
});

// ───────── Change status ─────────
reviewRouter.post('/reports/:id/status', async (req, res) => {
  const id = idParam.parse(req.params.id);
  const { status, reason } = z.object({
    status: z.enum(REPORT_STATUSES).exclude(['DUPLICATE']),
    reason: z.string().trim().max(500).optional(),
  }).parse(req.body);
  const report = await loadInScope(id, req.user!, true);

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
        ...(report.status === 'DUPLICATE' ? { duplicateOfId: null } : {}),
      },
    }),
    prisma.reportStatusHistory.create({ data: { reportId: id, fromStatus: report.status, toStatus: status, userId: req.user!.id, reason: reason ?? null } }),
  ]);
  if (report.status === 'DUPLICATE' && report.duplicateOfId) {
    // Un-merged: the original loses this confirmation; the pair is open for a new decision.
    await recomputePriority(report.duplicateOfId);
    await prisma.duplicateCandidate.updateMany({
      where: { decision: 'CONFIRMED', OR: [{ reportId: id, matchId: report.duplicateOfId }, { reportId: report.duplicateOfId, matchId: id }] },
      data: { decision: 'REJECTED', decidedById: req.user!.id, decidedAt: now },
    });
  }
  await audit(req, 'report.status', 'Report', id, { status: report.status }, { status, reason });
  await notify(report.authorId, 'report.statusChanged', { reportId: id, reference: report.reference, from: report.status, to: status, reason: reason ?? null });
  // Only once a conversation exists: a status change alone should not open a chat.
  if (await prisma.reportConversation.count({ where: { reportId: id, messageCount: { gt: 0 } } })) {
    await systemMessage(id, `تغيّرت حالة البلاغ إلى «${STATUS_LABEL[status]}»${reason ? `: ${reason}` : '.'}`);
  }

  const full = await prisma.report.findUniqueOrThrow({ where: { id }, include: reportInclude });
  res.json({ report: ownerView(full) });
});

// ───────── "After" photos: the fixed place, compared with the report photos by the AI ─────────
reviewRouter.post('/reports/:id/resolution', uploadImages, async (req, res) => {
  const report = await loadInScope(idParam.parse(req.params.id), req.user!, true);
  const files = (req.files as Express.Multer.File[] | undefined) ?? [];
  await addResolutionImages(report.id, files.map((f) => f.buffer), req.user!.id);
  await audit(req, 'report.resolutionPhotos', 'Report', report.id, null, { photos: files.length });
  const full = await prisma.report.findUniqueOrThrow({ where: { id: report.id }, include: reportInclude });
  res.status(201).json({ report: ownerView(full) });
});

reviewRouter.delete('/resolution-images/:imageId', async (req, res) => {
  const imageId = idParam.parse(req.params.imageId);
  const img = await prisma.resolutionImage.findUnique({ where: { id: imageId }, select: { reportId: true } });
  if (!img) throw HttpError.notFound();
  await loadInScope(img.reportId, req.user!, true); // only the responsible team
  await removeResolutionImage(imageId);
  res.status(204).end();
});

// ───────── Correct category / severity, or set priority by hand ─────────
reviewRouter.patch('/reports/:id', async (req, res) => {
  const id = idParam.parse(req.params.id);
  const input = z.object({
    categoryCode: z.string().max(40).optional(),
    severity: z.enum(SEVERITIES).optional(),
    // The extracted information (AI summary) can be corrected too (FR-09).
    summary: z.string().trim().min(3).max(1000).optional(),
    priority: z.object({ score: z.number().int().min(0).max(100), reason: z.string().trim().min(3).max(300) }).nullable().optional(),
  }).parse(req.body);
  const report = await loadInScope(id, req.user!, true);
  const data: Prisma.ReportUpdateInput = {};

  if (input.categoryCode && input.categoryCode !== report.category?.code) {
    const category = await prisma.category.findFirst({ where: { code: input.categoryCode, isActive: true } });
    if (!category) throw HttpError.badRequest('reports.unknownCategory');
    data.category = { connect: { id: category.id } };
  }
  if (input.severity) data.severity = input.severity;
  if (input.summary !== undefined) data.summary = input.summary;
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
    { category: report.category?.code, severity: report.severity, priority: report.priorityScore, summary: report.summary },
    { category: after.category?.code, severity: after.severity, priority: after.priorityScore, summary: after.summary, reason: input.priority?.reason });
  if (data.category) await notify(report.authorId, 'report.categoryChanged', { reportId: id, reference: report.reference, category: after.category?.nameAr });
  res.json({ report: ownerView(after) });
});

// ───────── Internal notes ─────────
reviewRouter.post('/reports/:id/notes', async (req, res) => {
  const id = idParam.parse(req.params.id);
  const { body } = z.object({ body: z.string().trim().min(2, 'validation.required').max(2000) }).parse(req.body);
  await loadInScope(id, req.user!, true);
  const note = await prisma.reportNote.create({ data: { reportId: id, userId: req.user!.id, body }, include: { user: { select: { name: true } } } });
  res.status(201).json({ note: { id: note.id, body: note.body, createdAt: note.createdAt, by: note.user?.name ?? null, mine: true } });
});

reviewRouter.delete('/notes/:noteId', async (req, res) => {
  const note = await prisma.reportNote.findUnique({ where: { id: idParam.parse(req.params.noteId) } });
  if (!note || note.userId !== req.user!.id) throw HttpError.notFound();
  await prisma.reportNote.delete({ where: { id: note.id } });
  res.status(204).end();
});

// ───────── Duplicate candidates (SPEC page 27) ─────────

/** Both reports of a pair must be inside the reviewer's scope. */
const pairScope = (user: SessionUser): Prisma.DuplicateCandidateWhereInput => ({ report: reviewScope(user), match: reviewScope(user) });

const pairReport = (r: Prisma.ReportGetPayload<{ include: typeof reportInclude & { author: { select: { name: true } } } }>) =>
  ({ ...ownerView(r), authorName: r.author?.name ?? null });

reviewRouter.get('/duplicates', async (req, res) => {
  const q = z.object({
    decision: z.enum(['PENDING', 'CONFIRMED', 'REJECTED']).default('PENDING'),
    page: z.coerce.number().int().min(1).default(1),
  }).parse(req.query);
  const where: Prisma.DuplicateCandidateWhereInput = { AND: [pairScope(req.user!), { decision: q.decision }] };
  const include = { ...reportInclude, author: { select: { name: true } } };
  const [total, rows, pending] = await Promise.all([
    prisma.duplicateCandidate.count({ where }),
    prisma.duplicateCandidate.findMany({
      where, include: { report: { include }, match: { include } },
      orderBy: q.decision === 'PENDING' ? [{ totalScore: 'desc' }, { id: 'desc' }] : [{ decidedAt: 'desc' }],
      skip: (q.page - 1) * 10, take: 10,
    }),
    prisma.duplicateCandidate.count({ where: { AND: [pairScope(req.user!), { decision: 'PENDING' }] } }),
  ]);
  res.json({
    candidates: rows.map(({ report, match, ...c }) => ({ ...c, report: pairReport(report), match: pairReport(match) })),
    total, pending, page: q.page, pageSize: 10,
  });
});

reviewRouter.post('/duplicates/:id/decide', async (req, res) => {
  const id = idParam.parse(req.params.id);
  const input = z.object({
    decision: z.enum(['CONFIRMED', 'REJECTED']),
    /** Which of the two reports is kept as the original (default: the older one). */
    originalId: z.number().int().optional(),
  }).parse(req.body);
  const user = req.user!;
  const acting = actionScope(user);
  if (!acting) throw HttpError.forbidden('review.adminOversight');
  const candidate = await prisma.duplicateCandidate.findFirst({ where: { AND: [{ id }, { report: acting, match: acting }] } });
  if (!candidate) throw HttpError.notFound();
  if (candidate.decision !== 'PENDING') throw HttpError.conflict('duplicates.alreadyDecided');
  const now = new Date();

  if (input.decision === 'REJECTED') {
    await prisma.duplicateCandidate.update({ where: { id }, data: { decision: 'REJECTED', decidedById: user.id, decidedAt: now } });
    await audit(req, 'duplicate.reject', 'DuplicateCandidate', id, null, { reportId: candidate.reportId, matchId: candidate.matchId });
    res.json({ ok: true });
    return;
  }

  const originalId = input.originalId ?? candidate.matchId;
  if (originalId !== candidate.matchId && originalId !== candidate.reportId) throw HttpError.badRequest();
  const duplicateId = originalId === candidate.matchId ? candidate.reportId : candidate.matchId;
  const [original, duplicate] = await Promise.all([
    prisma.report.findUniqueOrThrow({ where: { id: originalId } }),
    prisma.report.findUniqueOrThrow({ where: { id: duplicateId } }),
  ]);
  if (!['NEW', 'UNDER_REVIEW', 'VERIFIED', 'IN_PROGRESS'].includes(original.status)) throw HttpError.conflict('duplicates.originalClosed');
  if (duplicate.status === 'DUPLICATE') throw HttpError.conflict('duplicates.alreadyDuplicate');
  // A closed report finished its cycle: it is never reopened as someone else's duplicate.
  if (duplicate.status === 'CLOSED') throw HttpError.conflict('duplicates.duplicateClosed');

  await prisma.$transaction([
    prisma.report.update({
      where: { id: duplicateId },
      data: { status: 'DUPLICATE', duplicateOfId: originalId, isPubliclyVisible: false, reviewedAt: duplicate.reviewedAt ?? now },
    }),
    // Reports that pointed at the duplicate now point at the original (no chains).
    prisma.report.updateMany({ where: { duplicateOfId: duplicateId }, data: { duplicateOfId: originalId } }),
    prisma.reportStatusHistory.create({
      data: { reportId: duplicateId, fromStatus: duplicate.status, toStatus: 'DUPLICATE', userId: user.id, reason: `مكرر للبلاغ ${original.reference}` },
    }),
    prisma.duplicateCandidate.update({ where: { id }, data: { decision: 'CONFIRMED', decidedById: user.id, decidedAt: now } }),
    // Other open questions about the duplicate are moot now.
    prisma.duplicateCandidate.deleteMany({ where: { id: { not: id }, decision: 'PENDING', OR: [{ reportId: duplicateId }, { matchId: duplicateId }] } }),
  ]);
  await recomputePriority(originalId);
  await audit(req, 'duplicate.merge', 'Report', duplicateId, { status: duplicate.status }, { status: 'DUPLICATE', duplicateOf: originalId });
  await notify(duplicate.authorId, 'report.markedDuplicate', { reportId: duplicateId, reference: duplicate.reference, original: original.reference });
  res.json({ ok: true, originalId, duplicateId });
});

// ───────── Operations map (SPEC page 28): exact positions inside the reviewer's scope ─────────
reviewRouter.get('/map', async (req, res) => {
  const q = z.object({
    statuses: z.string().optional().transform((s) => (s ? s.split(',').filter((x) => (REPORT_STATUSES as readonly string[]).includes(x)) : undefined)),
    category: z.string().max(40).optional(),
    areaId: z.coerce.number().int().optional(),
    priority: z.enum(PRIORITY_LEVELS).optional(),
    from: z.coerce.date().optional(),
    to: z.coerce.date().optional(),
  }).parse(req.query);
  const filters: Prisma.ReportWhereInput[] = [reviewScope(req.user!)];
  if (q.statuses?.length) filters.push({ status: { in: q.statuses as (typeof REPORT_STATUSES)[number][] } });
  if (q.category) filters.push({ category: { code: q.category } });
  if (q.areaId) filters.push({ areaId: q.areaId });
  if (q.priority) filters.push({ priorityLevel: q.priority });
  if (q.from || q.to) filters.push({ createdAt: { ...(q.from ? { gte: q.from } : {}), ...(q.to ? { lte: q.to } : {}) } });

  const LIMIT = 3000;
  const rows = await prisma.report.findMany({
    where: { AND: filters },
    select: {
      id: true, reference: true, status: true, latitude: true, longitude: true, priorityScore: true, priorityLevel: true,
      severity: true, summary: true, description: true, createdAt: true, confirmationsCount: true,
      category: { select: { code: true, nameAr: true, color: true } },
    },
    orderBy: { createdAt: 'desc' },
    take: LIMIT + 1,
  });
  res.json({
    truncated: rows.length > LIMIT,
    points: rows.slice(0, LIMIT).map(({ latitude, longitude, description, summary, ...r }) => ({
      ...r, latitude: Number(latitude), longitude: Number(longitude), summary: summary ?? description.slice(0, 120),
    })),
  });
});

// ───────── Areas a reviewer can filter by ─────────
reviewRouter.get('/areas', async (req, res) => {
  const user = req.user!;
  const areas = await prisma.area.findMany({
    where: user.role === 'ADMIN' ? {} : { organizationId: { in: user.memberships.map((m) => m.organizationId) } },
    select: { id: true, name: true, type: true, polygon: true, organization: { select: { name: true } } },
    orderBy: { name: 'asc' },
  });
  res.json({ areas });
});
