import { createReportSchema, REPORT_STATUSES, REPORT_STAGE_KEYS, REPORT_STAGES, type ReportStage } from '@balligh/shared';
import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../db.ts';
import { requireAuth, type SessionUser } from '../lib/auth.ts';
import { audit } from '../lib/audit.ts';
import { HttpError } from '../lib/errors.ts';
import { rateLimit } from '../lib/rateLimit.ts';
import { isWav, uploadAudio, uploadImages } from '../lib/upload.ts';
import { draftFromPhotos, draftFromVoice, NOT_A_PROBLEM } from '../services/ai.ts';
import { imageForAnalysis } from '../services/images.ts';
import { notify } from '../services/notifications.ts';
import { reviewScope } from '../services/review.ts';
import { submitFeedback } from '../services/resolution.ts';
import { softDeleteReport } from '../services/deletion.ts';
import {
  createReport, findNearbyOpen, ownerView, recomputePriority, reportInclude, runAnalysis,
} from '../services/reports.ts';

export const reportsRouter = Router();
reportsRouter.use(requireAuth);

/**
 * Image-first reporting: before submitting, the AI looks at the photos and drafts the description,
 * category and severity, and asks what the photo cannot show. Nothing is stored here; the reporter
 * reviews the draft and sends the report as usual. Failures return { ok: false } so the form still works.
 */
export async function draftForPhotos(files: Express.Multer.File[]) {
  if (!files.length) throw HttpError.badRequest('reports.imageRequired');
  const images = await Promise.all(files.slice(0, 3).map(async (f) => ({ data: await imageForAnalysis(f.buffer), mimeType: 'image/jpeg' })));
  const categories = await prisma.category.findMany({ where: { isActive: true }, orderBy: { sortOrder: 'asc' } });
  const result = await draftFromPhotos({ images, categories });
  if (!result.ok) return { ok: false as const };
  const d = result.draft;
  return {
    ok: true as const,
    model: result.model,
    latencyMs: result.latencyMs,
    notAProblem: d.category === NOT_A_PROBLEM,
    categoryCode: d.category === NOT_A_PROBLEM ? null : d.category,
    confidence: d.confidence,
    severity: d.severity,
    description: d.description_ar.trim(),
    hazards: d.hazards,
    containsPeople: d.contains_people_or_faces,
    questions: d.follow_up_questions,
  };
}

/**
 * Voice reporting: the spoken description becomes text and a clear report description, with a suggested
 * category. The audio is only held in memory for this request and never stored.
 */
export async function draftForVoice(file: Express.Multer.File | undefined, rawTranscript: unknown) {
  const transcript = typeof rawTranscript === 'string' ? rawTranscript.trim().slice(0, 4000) : '';
  if (!transcript && (!file || !isWav(file.buffer))) throw HttpError.badRequest('reports.voiceInvalid');
  const categories = await prisma.category.findMany({ where: { isActive: true }, orderBy: { sortOrder: 'asc' } });
  const result = await draftFromVoice(transcript ? { transcript, categories } : { audio: file!.buffer, mimeType: 'audio/wav', categories });
  if (!result.ok) {
    console.warn(`voice draft failed after ${result.latencyMs} ms: ${result.error}`);
    return { ok: false as const };
  }
  const d = result.draft;
  const isProblem = d.is_report && d.category !== NOT_A_PROBLEM && d.description_ar.trim().length > 0;
  return {
    ok: true as const,
    model: result.model,
    latencyMs: result.latencyMs,
    transcript: d.transcript.trim(),
    description: isProblem ? d.description_ar.trim() : '',
    notAProblem: !isProblem,
    categoryCode: isProblem ? d.category : null,
    confidence: d.confidence,
    severity: d.severity,
    removedPersonalData: d.removed_personal_data,
  };
}

/** The create-report form fields, as sent in a multipart request. */
export function parseReportForm(body: Record<string, string>) {
  return createReportSchema.parse({
    ...body,
    latitude: Number(body.latitude),
    longitude: Number(body.longitude),
    accuracy: body.accuracy ? Number(body.accuracy) : undefined,
    categoryCode: body.categoryCode || undefined,
    observedAt: body.observedAt || undefined,
  });
}

const draftLimiter = rateLimit({ windowMs: 60_000, max: 8, key: (req) => `draft:${req.user?.id}` });

/**
 * Image-first reporting: before submitting, the AI looks at the photos and drafts the description,
 * category and severity, and asks what the photo cannot show. Nothing is stored here; the reporter
 * reviews the draft and sends the report as usual. Failures return { ok: false } so the form still works.
 */
const voiceLimiter = rateLimit({ windowMs: 60_000, max: 6, key: (req) => `voice:${req.user?.id}` });

reportsRouter.post('/voice', voiceLimiter, uploadAudio, async (req, res) => {
  const body = await draftForVoice(req.file, req.body?.transcript);
  await audit(req, 'report.voiceDraft', 'User', req.user!.id, null, { ok: body.ok, bytes: req.file?.size ?? 0, text: !req.file });
  res.json(body);
});

reportsRouter.post('/draft', draftLimiter, uploadImages, async (req, res) => {
  const files = (req.files as Express.Multer.File[] | undefined) ?? [];
  const body = await draftForPhotos(files);
  await audit(req, 'report.aiDraft', 'User', req.user!.id, null, { ok: body.ok, images: files.length });
  res.json(body);
});

/**
 * The reporter sees their own report; staff only reports inside their review scope (their organization's
 * areas, or everything for system admins). Anyone else gets "not found", never "forbidden", so report ids
 * cannot be probed.
 */
async function loadVisible(id: number, user: SessionUser) {
  const report = await prisma.report.findUnique({ where: { id }, include: reportInclude });
  if (!report) throw HttpError.notFound('reports.notFound');
  const isOwner = report.authorId === user.id;
  if (!isOwner) {
    const isStaff = user.role === 'ADMIN' || user.memberships.length > 0;
    const inScope = isStaff && (await prisma.report.count({ where: { AND: [{ id }, reviewScope(user)] } })) > 0;
    if (!inScope) throw HttpError.notFound('reports.notFound');
  }
  return { report, isOwner };
}

const idParam = z.coerce.number().int().positive();

// Create (multipart: images[] + fields)
reportsRouter.post('/', uploadImages, async (req, res) => {
  const files = (req.files as Express.Multer.File[] | undefined) ?? [];
  const input = parseReportForm(req.body);
  const created = await createReport(req.user!, input, files.map((f) => f.buffer));
  const full = await prisma.report.findUniqueOrThrow({ where: { id: created.id }, include: reportInclude });
  res.status(201).json({ report: ownerView(full) });
});

// The reporter's answer after closing: fixed (with a rating) or not fixed (reopens the report).
export const feedbackSchema = z.object({
  resolved: z.boolean(),
  rating: z.number().int().min(1).max(5).optional(),
  comment: z.string().trim().max(1000).optional(),
});

reportsRouter.post('/:id/feedback', async (req, res) => {
  const { report, isOwner } = await loadVisible(idParam.parse(req.params.id), req.user!);
  if (!isOwner) throw HttpError.notFound('reports.notFound');
  const input = feedbackSchema.parse(req.body);
  await submitFeedback(report.id, req.user!.id, input);
  await audit(req, input.resolved ? 'report.confirmedFixed' : 'report.reopened', 'Report', report.id, null, { rating: input.rating ?? null });
  const full = await prisma.report.findUniqueOrThrow({ where: { id: report.id }, include: reportInclude });
  res.json({ report: ownerView(full) });
});

// My reports, newest first, with status filter, search and pagination
reportsRouter.get('/mine', async (req, res) => {
  const q = z.object({
    status: z.enum(REPORT_STATUSES).optional(),
    stage: z.enum(REPORT_STAGE_KEYS as [ReportStage, ...ReportStage[]]).optional(),
    search: z.string().trim().max(100).optional(),
    page: z.coerce.number().int().min(1).default(1),
    pageSize: z.coerce.number().int().min(1).max(50).default(12),
  }).parse(req.query);
  const where = {
    authorId: req.user!.id,
    ...(q.status ? { status: q.status } : q.stage ? { status: { in: [...REPORT_STAGES[q.stage]] } } : {}),
    ...(q.search ? { OR: [{ description: { contains: q.search } }, { reference: { contains: q.search } }, { summary: { contains: q.search } }] } : {}),
  };
  const [total, rows, counts] = await Promise.all([
    prisma.report.count({ where }),
    prisma.report.findMany({ where, include: reportInclude, orderBy: { createdAt: 'desc' }, skip: (q.page - 1) * q.pageSize, take: q.pageSize }),
    prisma.report.groupBy({ by: ['status'], where: { authorId: req.user!.id }, _count: true }),
  ]);
  res.json({
    reports: rows.map(ownerView),
    total,
    page: q.page,
    pageSize: q.pageSize,
    countsByStatus: Object.fromEntries(counts.map((c) => [c.status, c._count])),
  });
});

// Open reports near a point (new-report wizard: "is it one of these?")
reportsRouter.get('/nearby', async (req, res) => {
  const q = z.object({ lat: z.coerce.number().min(-90).max(90), lng: z.coerce.number().min(-180).max(180) }).parse(req.query);
  const nearby = await findNearbyOpen(q.lat, q.lng);
  res.json({
    reports: nearby.slice(0, 10).map(({ report, distance }) => ({
      id: report.id,
      reference: report.reference,
      status: report.status,
      summary: report.summary ?? report.description.slice(0, 140),
      category: report.category,
      distanceMeters: Math.round(distance),
      createdAt: report.createdAt,
      confirmationsCount: report.confirmationsCount,
      thumbUrl: report.images[0] ? `/uploads/${report.images[0].thumbPath}` : null,
      mine: report.authorId === req.user!.id,
    })),
  });
});

// One report with its analysis and timeline
/**
 * The reporter removes their own report. It disappears from their list, the map and the team's queue,
 * but is kept in the admin's trash (it may matter later) and can be restored from there.
 */
reportsRouter.delete('/:id', async (req, res) => {
  const id = idParam.parse(req.params.id);
  const report = await prisma.report.findUnique({ where: { id }, select: { authorId: true, reference: true } });
  if (!report || report.authorId !== req.user!.id) throw HttpError.notFound();
  await softDeleteReport(id, 'AUTHOR');
  await audit(req, 'report.deleted', 'Report', id, null, { reference: report.reference, by: 'AUTHOR' });
  res.json({ ok: true });
});

reportsRouter.get('/:id', async (req, res) => {
  const { report, isOwner } = await loadVisible(idParam.parse(req.params.id), req.user!);
  const [analyses, history, confirmed] = await Promise.all([
    prisma.aiAnalysis.findMany({ where: { reportId: report.id }, orderBy: { createdAt: 'desc' }, take: 5 }),
    prisma.reportStatusHistory.findMany({ where: { reportId: report.id }, orderBy: { createdAt: 'asc' }, include: { user: { select: { name: true } } } }),
    prisma.reportConfirmation.findUnique({ where: { reportId_userId: { reportId: report.id, userId: req.user!.id } } }),
  ]);
  res.json({
    report: ownerView(report),
    isOwner,
    confirmedByMe: !!confirmed,
    analysis: analyses[0]
      ? {
          status: analyses[0].status, model: analyses[0].model, categoryCode: analyses[0].categoryCode, confidence: analyses[0].confidence,
          severity: analyses[0].severity, summary: analyses[0].summary, hazards: analyses[0].hazards, keywords: analyses[0].keywords,
          imageTextConsistent: analyses[0].imageTextConsistent, latencyMs: analyses[0].latencyMs, createdAt: analyses[0].createdAt,
        }
      : null,
    history: history.map((h) => ({
      fromStatus: h.fromStatus, toStatus: h.toStatus, reason: h.reason, createdAt: h.createdAt,
      // Reporters see "a reviewer" rather than staff names.
      by: isOwner && h.userId !== req.user!.id ? null : h.user?.name ?? null,
    })),
  });
});

// The reporter corrects the category while the report is still new
reportsRouter.patch('/:id/category', async (req, res) => {
  const id = idParam.parse(req.params.id);
  const { categoryCode } = z.object({ categoryCode: z.string().max(40) }).parse(req.body);
  const report = await prisma.report.findUnique({ where: { id } });
  if (!report || report.authorId !== req.user!.id) throw HttpError.notFound('reports.notFound');
  if (report.status !== 'NEW') throw HttpError.conflict('reports.alreadyReviewed');
  const category = await prisma.category.findFirst({ where: { code: categoryCode, isActive: true } });
  if (!category) throw HttpError.badRequest('reports.unknownCategory');
  await prisma.report.update({ where: { id }, data: { categoryId: category.id } });
  await recomputePriority(id);
  const full = await prisma.report.findUniqueOrThrow({ where: { id }, include: reportInclude });
  res.json({ report: ownerView(full) });
});

// "I see this problem too": raises priority instead of creating a duplicate
reportsRouter.post('/:id/confirm', async (req, res) => {
  const id = idParam.parse(req.params.id);
  const report = await prisma.report.findUnique({ where: { id } });
  if (!report || !['NEW', 'UNDER_REVIEW', 'VERIFIED', 'IN_PROGRESS'].includes(report.status)) throw HttpError.notFound('reports.notFound');
  if (report.authorId === req.user!.id) throw HttpError.badRequest('reports.cannotConfirmOwn');
  const exists = await prisma.reportConfirmation.findUnique({ where: { reportId_userId: { reportId: id, userId: req.user!.id } } });
  if (!exists) {
    await prisma.$transaction([
      prisma.reportConfirmation.create({ data: { reportId: id, userId: req.user!.id } }),
      prisma.report.update({ where: { id }, data: { confirmationsCount: { increment: 1 } } }),
    ]);
    await recomputePriority(id);
    await notify(report.authorId, 'report.confirmed', { reportId: id, reference: report.reference, count: report.confirmationsCount + 1 });
  }
  const updated = await prisma.report.findUniqueOrThrow({ where: { id } });
  res.json({ confirmationsCount: updated.confirmationsCount });
});

// Retry a failed analysis (owner or staff)
reportsRouter.post('/:id/reanalyze', async (req, res) => {
  const { report } = await loadVisible(idParam.parse(req.params.id), req.user!);
  if (report.aiStatus === 'PENDING') throw HttpError.conflict('reports.analysisRunning');
  await prisma.report.update({ where: { id: report.id }, data: { aiStatus: 'PENDING' } });
  const job = runAnalysis(report.id).catch((e) => console.error('reanalyze failed', e));
  if (process.env.AI_MODE === 'mock') await job;
  res.status(202).json({ ok: true });
});
