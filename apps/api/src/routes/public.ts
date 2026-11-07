import { contactSchema } from '@balligh/shared';
import { Router } from 'express';
import { prisma } from '../db.ts';
import { rateLimit } from '../lib/rateLimit.ts';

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

publicRouter.post('/contact', rateLimit({ windowMs: 60 * 60_000, max: 5 }), async (req, res) => {
  const input = contactSchema.parse(req.body);
  await prisma.contactMessage.create({ data: input });
  res.status(201).json({ ok: true });
});
