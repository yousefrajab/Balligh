/**
 * Early warning (services/healthRisk.ts) for the teams: the risk of every area they cover, the open
 * alerts, and acknowledging one with what is being done. Admins can run the check at once.
 */
import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../db.ts';
import { audit } from '../lib/audit.ts';
import { requireReviewer, type SessionUser } from '../lib/auth.ts';
import { HttpError } from '../lib/errors.ts';
import { areaRisks, HAZARDS, RISK_WEIGHTS, runHealthCheck, WINDOW_DAYS } from '../services/healthRisk.ts';

export const healthRouter = Router();
healthRouter.use(requireReviewer);

/** The areas a user answers for: all for admins, their organizations' areas for the others. */
async function myAreaIds(user: SessionUser) {
  if (user.role === 'ADMIN') return undefined;
  const areas = await prisma.area.findMany({ where: { organizationId: { in: user.memberships.map((m) => m.organizationId) } }, select: { id: true } });
  return areas.map((a) => a.id);
}

healthRouter.get('/', async (req, res) => {
  const ids = await myAreaIds(req.user!);
  const [areas, alerts] = await Promise.all([
    areaRisks(ids),
    prisma.healthAlert.findMany({
      where: { ...(ids ? { areaId: { in: ids } } : {}), OR: [{ resolvedAt: null }, { resolvedAt: { gte: new Date(Date.now() - 30 * 86_400_000) } }] },
      include: { area: { select: { name: true, type: true } }, acknowledgedBy: { select: { name: true } } },
      orderBy: [{ resolvedAt: { sort: 'asc', nulls: 'first' } }, { updatedAt: 'desc' }],
      take: 50,
    }),
  ]);
  res.json({ areas, alerts, method: { windowDays: WINDOW_DAYS, weights: RISK_WEIGHTS, hazards: HAZARDS } });
});

healthRouter.post('/alerts/:id/acknowledge', async (req, res) => {
  const id = z.coerce.number().int().positive().parse(req.params.id);
  const { note } = z.object({ note: z.string().trim().min(3, 'validation.required').max(500) }).parse(req.body);
  const alert = await prisma.healthAlert.findUnique({ where: { id }, include: { area: { select: { organizationId: true } } } });
  const ids = await myAreaIds(req.user!);
  if (!alert || (ids && !ids.includes(alert.areaId))) throw HttpError.notFound();
  // Acknowledging means "our team is on it": the area's own organization does that, not an overseeing admin.
  if (!req.user!.memberships.some((m) => m.organizationId === alert.area.organizationId)) throw HttpError.forbidden('review.adminOversight');
  const updated = await prisma.healthAlert.update({ where: { id }, data: { acknowledgedAt: new Date(), acknowledgedById: req.user!.id, note } });
  await audit(req, 'health.acknowledged', 'HealthAlert', id, null, { note });
  res.json({ alert: updated });
});

/** Admins: run the check now instead of waiting for the next half hour. */
healthRouter.post('/check', async (req, res) => {
  if (req.user!.role !== 'ADMIN') throw HttpError.forbidden();
  res.json({ changes: await runHealthCheck() });
});
