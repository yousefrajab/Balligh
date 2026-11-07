import { contactSchema } from '@balligh/shared';
import { Router } from 'express';
import { analytics, parseRange, rangeQuery } from '../services/analytics.ts';
import { z } from 'zod';
import { prisma } from '../db.ts';
import { HttpError } from '../lib/errors.ts';
import { rateLimit } from '../lib/rateLimit.ts';
import { publicView, reportInclude } from '../services/reports.ts';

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
    status: z.enum(['VERIFIED', 'CLOSED']).optional(),
    from: z.coerce.date().optional(),
    to: z.coerce.date().optional(),
  }).parse(req.query);
  const box = q.bbox?.split(',').map(Number);
  const rows = await prisma.report.findMany({
    where: {
      isPubliclyVisible: true,
      status: q.status ?? { in: ['VERIFIED', 'CLOSED'] },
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

publicRouter.post('/contact', rateLimit({ windowMs: 60 * 60_000, max: 5 }), async (req, res) => {
  const input = contactSchema.parse(req.body);
  await prisma.contactMessage.create({ data: input });
  res.status(201).json({ ok: true });
});
