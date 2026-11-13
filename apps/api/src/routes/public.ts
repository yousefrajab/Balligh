import { contactSchema } from '@balligh/shared';
import { Router } from 'express';
import { analytics, parseRange, rangeQuery } from '../services/analytics.ts';
import { z } from 'zod';
import { prisma } from '../db.ts';
import { HttpError } from '../lib/errors.ts';
import { rateLimit } from '../lib/rateLimit.ts';
import { audit } from '../lib/audit.ts';
import { sha256 } from '../lib/auth.ts';
import { uploadAudio, uploadImages } from '../lib/upload.ts';
import { createReport, publicView, reportInclude } from '../services/reports.ts';
import { getSettings } from '../services/settings.ts';
import { draftForPhotos, draftForVoice, feedbackSchema, parseReportForm } from './reports.ts';
import { resolutionView, submitFeedback } from '../services/resolution.ts';

/** Endpoints for visitors (no sign-in). Only published, anonymised information. */
export const publicRouter = Router();

publicRouter.get('/categories', async (_req, res) => {
  const categories = await prisma.category.findMany({
    where: { isActive: true },
    orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
    select: { id: true, code: true, nameAr: true, nameEn: true, descriptionAr: true, icon: true, color: true },
  });
  res.json({ categories });
});

/** Headline numbers for the home page. */
publicRouter.get('/stats/summary', async (_req, res) => {
  const visible = { isPubliclyVisible: true };
  const [reports, verified, closed, organizations, areas] = await Promise.all([
    prisma.report.count({ where: visible }),
    prisma.report.count({ where: { ...visible, status: 'VERIFIED' } }),
    prisma.report.count({ where: { ...visible, status: 'CLOSED' } }),
    prisma.organization.count({ where: { status: 'ACTIVE', isPublic: true } }),
    prisma.area.count(),
  ]);
  res.json({ reports, verified, closed, organizations, areas });
});

/**
 * Public statistics (SPEC page 6). Breakdowns use published reports only (verified or closed), so
 * unchecked or rejected reports never shape what the public sees; "received" counts everything.
 */
publicRouter.get('/stats', async (req, res) => {
  const q = rangeQuery.parse(req.query);
  const range = parseRange(q.from, q.to);
  const [stats, received] = await Promise.all([
    analytics({ isPubliclyVisible: true }, range),
    prisma.report.count({ where: { createdAt: { gte: range.from, lte: range.to } } }),
  ]);
  res.set('Cache-Control', 'public, max-age=300');
  res.json({ ...stats, byArea: stats.byArea.filter((a) => a.id !== null), received, ai: undefined, reviewers: undefined });
});

publicRouter.get('/organizations', async (_req, res) => {
  const organizations = await prisma.organization.findMany({
    where: { status: 'ACTIVE', isPublic: true },
    orderBy: { name: 'asc' },
    select: {
      id: true, name: true, slug: true, type: true, description: true, logoPath: true, website: true,
      areas: { select: { id: true, name: true, type: true } },
    },
  });
  res.json({ organizations });
});

/**
 * Published reports for the public map: only verified/closed reports marked public,
 * at their rounded position, without author. Optional filters: bounding box, category, status, dates.
 */
publicRouter.get('/reports', async (req, res) => {
  const q = z.object({
    bbox: z.string().regex(/^-?[\d.]+,-?[\d.]+,-?[\d.]+,-?[\d.]+$/).optional(), // minLng,minLat,maxLng,maxLat
    category: z.string().max(40).optional(),
    status: z.enum(['VERIFIED', 'IN_PROGRESS', 'CLOSED']).optional(),
    from: z.coerce.date().optional(),
    to: z.coerce.date().optional(),
  }).parse(req.query);
  const box = q.bbox?.split(',').map(Number);
  const rows = await prisma.report.findMany({
    where: {
      isPubliclyVisible: true,
      status: q.status ?? { in: ['VERIFIED', 'IN_PROGRESS', 'CLOSED'] },
      ...(q.category ? { category: { code: q.category } } : {}),
      ...(q.from || q.to ? { observedAt: { ...(q.from ? { gte: q.from } : {}), ...(q.to ? { lte: q.to } : {}) } } : {}),
      ...(box ? { publicLongitude: { gte: box[0], lte: box[2] }, publicLatitude: { gte: box[1], lte: box[3] } } : {}),
    },
    include: { ...reportInclude, analyses: { select: { containsPeople: true } } },
    orderBy: { createdAt: 'desc' },
    take: 1000,
  });
  res.json({ reports: rows.map(publicView) });
});

publicRouter.get('/reports/:reference', async (req, res) => {
  const reference = z.string().regex(/^BL-\d{4}-\d{6}$/).parse(req.params.reference);
  const report = await prisma.report.findFirst({
    where: { reference, isPubliclyVisible: true },
    include: { ...reportInclude, analyses: { select: { containsPeople: true } } },
  });
  if (!report) throw HttpError.notFound('reports.notFound');
  res.json({ report: publicView(report) });
});

// ───────── Reporting without an account (research doc 4.4.1, FR-03) ─────────
// Limited per network address; the report gets a private tracking link instead of an author.
const guestLimiter = rateLimit({ windowMs: 60 * 60_000, max: 5, key: (req) => `guest-report:${req.ip}` });
const guestDraftLimiter = rateLimit({ windowMs: 60 * 60_000, max: 10, key: (req) => `guest-draft:${req.ip}` });

async function guestsAllowed() {
  if (!(await getSettings())['reports.allowGuests']) throw HttpError.forbidden('reports.guestsDisabled');
}

publicRouter.post('/reports/draft', guestDraftLimiter, uploadImages, async (req, res) => {
  await guestsAllowed();
  res.json(await draftForPhotos((req.files as Express.Multer.File[] | undefined) ?? []));
});

const guestVoiceLimiter = rateLimit({ windowMs: 60 * 60_000, max: 10, key: (req) => `guest-voice:${req.ip}` });
publicRouter.post('/reports/voice', guestVoiceLimiter, uploadAudio, async (req, res) => {
  await guestsAllowed();
  res.json(await draftForVoice(req.file, req.body?.transcript));
});

publicRouter.post('/reports', guestLimiter, uploadImages, async (req, res) => {
  await guestsAllowed();
  const files = (req.files as Express.Multer.File[] | undefined) ?? [];
  // Signed in after all: the report belongs to the account as usual.
  const created = await createReport(req.user ?? null, parseReportForm(req.body), files.map((f) => f.buffer));
  await audit(req, 'report.create', 'Report', created.id, null, { guest: !req.user });
  res.status(201).json({ reference: created.reference, trackingToken: created.trackingToken, id: req.user ? created.id : undefined });
});

async function trackedReport(reference: string, key: string) {
  return prisma.report.findFirst({
    where: { reference, trackingTokenHash: sha256(key) },
    include: { ...reportInclude, history: { orderBy: { createdAt: 'asc' }, select: { toStatus: true, reason: true, createdAt: true } } },
  });
}

/** The visitor's answer after closing, through the private link (same rules as for account holders). */
publicRouter.post('/track/:reference/feedback', async (req, res) => {
  const reference = z.string().regex(/^BL-\d{4}-\d{6}$/).parse(req.params.reference);
  const key = z.string().min(20).max(200).parse(req.query.key);
  const report = await trackedReport(reference, key);
  if (!report) throw HttpError.notFound('reports.notFound');
  const input = feedbackSchema.parse(req.body);
  await submitFeedback(report.id, null, input);
  await audit(req, input.resolved ? 'report.confirmedFixed' : 'report.reopened', 'Report', report.id, null, { rating: input.rating ?? null, guest: true });
  res.json({ ok: true });
});

/** A visitor follows their report with the private link: status, history, and the outcome. */
publicRouter.get('/track/:reference', async (req, res) => {
  const reference = z.string().regex(/^BL-\d{4}-\d{6}$/).parse(req.params.reference);
  const key = z.string().min(20).max(200).parse(req.query.key);
  const report = await trackedReport(reference, key);
  if (!report) throw HttpError.notFound('reports.notFound');
  res.json({
    report: {
      reference: report.reference, status: report.status, description: report.description, summary: report.summary,
      category: report.category, area: report.area, aiStatus: report.aiStatus, closeReason: report.closeReason,
      createdAt: report.createdAt, isPubliclyVisible: report.isPubliclyVisible,
      history: report.history,
      // Their own photos, and how it ended: after photos, the AI check, their answer.
      images: report.images.map((i) => ({ url: `/uploads/${i.path}`, thumbUrl: `/uploads/${i.thumbPath}`, width: i.width, height: i.height })),
      ...resolutionView(report),
    },
  });
});

publicRouter.post('/contact', rateLimit({ windowMs: 60 * 60_000, max: 5 }), async (req, res) => {
  const input = contactSchema.parse(req.body);
  await prisma.contactMessage.create({ data: input });
  res.status(201).json({ ok: true });
});
