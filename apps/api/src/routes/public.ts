import { contactSchema } from '@balligh/shared';
import { Router } from 'express';
import { analytics, parseRange, rangeQuery } from '../services/analytics.ts';
import { z } from 'zod';
import { prisma } from '../db.ts';
import { HttpError } from '../lib/errors.ts';
import { rateLimit } from '../lib/rateLimit.ts';
import { audit } from '../lib/audit.ts';
import { cached, cachedJson } from '../lib/cache.ts';
import { areasDataset, reportsDataset, SECTOR, toCsv, type Dataset } from '../services/hxl.ts';
import { sha256 } from '../lib/auth.ts';
import { uploadAudio, uploadImages } from '../lib/upload.ts';
import { createReport, publicView, reportInclude, toHour } from '../services/reports.ts';
import { getSettings } from '../services/settings.ts';
import { draftForPhotos, draftForVoice, feedbackSchema, parseReportForm } from './reports.ts';
import { resolutionView, submitFeedback } from '../services/resolution.ts';

/** Endpoints for visitors (no sign-in). Only published, anonymised information. */
export const publicRouter = Router();

/** Reports newer than this stay off the public map (privacy.publicDelayMinutes): never "someone is here now". */
async function publicCutoff() {
  return new Date(Date.now() - (await getSettings())['privacy.publicDelayMinutes'] * 60_000);
}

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
  res.setHeader('Cache-Control', 'public, max-age=30');
  res.type('json').send(await cachedJson('public:summary', 30_000, async () => {
    const [reports, verified, closed, organizations, areas] = await Promise.all([
      prisma.report.count({ where: visible }),
      prisma.report.count({ where: { ...visible, status: 'VERIFIED' } }),
      prisma.report.count({ where: { ...visible, status: 'CLOSED' } }),
      prisma.organization.count({ where: { status: 'ACTIVE', isPublic: true } }),
      prisma.area.count(),
    ]);
    return { reports, verified, closed, organizations, areas };
  }));
});

/**
 * Public statistics (SPEC page 6). Breakdowns use published reports only (verified or closed), so
 * unchecked or rejected reports never shape what the public sees; "received" counts everything.
 */
publicRouter.get('/stats', async (req, res) => {
  const q = rangeQuery.parse(req.query);
  // Keyed on what was asked (the dates as written), so "the last 90 days" is shared by everyone for a minute.
  const key = `public:stats:${String(req.query.from ?? '')}:${String(req.query.to ?? '')}`;
  res.set('Cache-Control', 'public, max-age=300');
  res.type('json').send(await cachedJson(key, 60_000, async () => {
    const range = parseRange(q.from, q.to);
    const [stats, received] = await Promise.all([
      analytics({ isPubliclyVisible: true }, range),
      prisma.report.count({ where: { createdAt: { gte: range.from, lte: range.to } } }),
    ]);
    return { ...stats, byArea: stats.byArea.filter((a) => a.id !== null), received, ai: undefined, reviewers: undefined };
  }));
});

// ───────── Open data (HXL, for humanitarian partners and HDX) ─────────
const OPEN_DATA_MS = 5 * 60_000;
const openData = { reports: reportsDataset, areas: areasDataset } as const;

/** What the open-data page shows: size, a preview, and the sector of every problem type. */
publicRouter.get('/open-data', async (_req, res) => {
  res.setHeader('Cache-Control', 'public, max-age=300');
  res.type('json').send(await cachedJson('public:open-data', OPEN_DATA_MS, async () => {
    const [reports, areas] = await Promise.all([reportsDataset(), areasDataset()]);
    const preview = (d: Dataset) => ({ headers: d.headers, tags: d.tags, rows: d.rows.slice(0, 6), total: d.rows.length });
    return { generatedAt: new Date(), reports: preview(reports), areas: preview(areas), sectors: SECTOR };
  }));
});

publicRouter.get('/open-data/:name.csv', async (req, res) => {
  const name = z.enum(['reports', 'areas']).parse(req.params.name);
  const csv = await cached(`public:open-data:${name}`, OPEN_DATA_MS, async () => toCsv(await openData[name]()));
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="balligh-${name}-hxl.csv"`);
  res.setHeader('Cache-Control', 'public, max-age=300');
  // Other organizations' tools (HXL Proxy, dashboards) may read it straight from here.
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.send(csv);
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
  // Only what a map marker and the list beside it show; photos, "after" photos and ratings belong to
  // the report's own page. Cached for 20 s: a crowd opening the map costs one query, not one each.
  res.setHeader('Cache-Control', 'public, max-age=20');
  res.type('json').send(await cachedJson(`public:map:${JSON.stringify(q)}`, 20_000, async () => {
    const rows = await prisma.report.findMany({
      where: {
        isPubliclyVisible: true,
        createdAt: { lte: await publicCutoff() },
        status: q.status ?? { in: ['VERIFIED', 'IN_PROGRESS', 'CLOSED'] },
        ...(q.category ? { category: { code: q.category } } : {}),
        ...(q.from || q.to ? { observedAt: { ...(q.from ? { gte: q.from } : {}), ...(q.to ? { lte: q.to } : {}) } } : {}),
        ...(box ? { publicLongitude: { gte: box[0], lte: box[2] }, publicLatitude: { gte: box[1], lte: box[3] } } : {}),
      },
      select: {
        reference: true, status: true, summary: true, description: true, severity: true, publicLatitude: true, publicLongitude: true,
        confirmationsCount: true, observedAt: true, createdAt: true,
        category: reportInclude.category, area: { select: { name: true, type: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: 1000,
    });
    return {
      reports: rows.map((r) => ({
        reference: r.reference, status: r.status, summary: r.summary ?? r.description.slice(0, 160), category: r.category, severity: r.severity,
        latitude: Number(r.publicLatitude), longitude: Number(r.publicLongitude), area: r.area,
        confirmationsCount: r.confirmationsCount, observedAt: toHour(r.observedAt), createdAt: toHour(r.createdAt),
      })),
    };
  }));
});

publicRouter.get('/reports/:reference', async (req, res) => {
  const reference = z.string().regex(/^BL-\d{4}-\d{6}$/).parse(req.params.reference);
  const report = await prisma.report.findFirst({
    where: { reference, isPubliclyVisible: true, createdAt: { lte: await publicCutoff() } },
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
