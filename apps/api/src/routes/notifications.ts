import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../db.ts';
import { requireAuth } from '../lib/auth.ts';

/** The signed-in user's notifications (SPEC page 22). */
export const notificationsRouter = Router();
notificationsRouter.use(requireAuth);

notificationsRouter.get('/', async (req, res) => {
  const q = z.object({ page: z.coerce.number().int().min(1).default(1), unread: z.coerce.boolean().optional() }).parse(req.query);
  const where = { userId: req.user!.id, ...(q.unread ? { readAt: null } : {}) };
  const [items, total, unread] = await Promise.all([
    prisma.notification.findMany({ where, orderBy: { createdAt: 'desc' }, skip: (q.page - 1) * 20, take: 20 }),
    prisma.notification.count({ where }),
    prisma.notification.count({ where: { userId: req.user!.id, readAt: null } }),
  ]);
  res.json({ notifications: items, total, unread, page: q.page });
});

notificationsRouter.get('/unread-count', async (req, res) => {
  res.json({ unread: await prisma.notification.count({ where: { userId: req.user!.id, readAt: null } }) });
});

notificationsRouter.post('/:id/read', async (req, res) => {
  await prisma.notification.updateMany({ where: { id: Number(req.params.id), userId: req.user!.id, readAt: null }, data: { readAt: new Date() } });
  res.status(204).end();
});

notificationsRouter.post('/read-all', async (req, res) => {
  await prisma.notification.updateMany({ where: { userId: req.user!.id, readAt: null }, data: { readAt: new Date() } });
  res.status(204).end();
});
