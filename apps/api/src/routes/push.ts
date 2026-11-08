import { pushSubscriptionSchema } from '@balligh/shared';
import { Router } from 'express';
import { z } from 'zod';
import { config } from '../config.ts';
import { prisma } from '../db.ts';
import { requireAuth } from '../lib/auth.ts';
import { HttpError } from '../lib/errors.ts';
import { rateLimit } from '../lib/rateLimit.ts';
import { pushEnabled, sendPush } from '../services/push.ts';

/** Web Push: devices that agreed to receive notifications while the site is closed. */
export const pushRouter = Router();

/** The public half of our signing key, needed by the browser to subscribe. */
pushRouter.get('/key', (_req, res) => {
  res.json({ enabled: pushEnabled(), publicKey: pushEnabled() ? config.VAPID_PUBLIC_KEY : null });
});

pushRouter.use(requireAuth);

/** This device's subscription, for the signed-in user. A device moving to another account changes owner. */
pushRouter.post('/subscribe', async (req, res) => {
  if (!pushEnabled() && config.NODE_ENV !== 'test') throw HttpError.conflict('push.disabled');
  const { endpoint, keys } = pushSubscriptionSchema.parse(req.body);
  const userAgent = req.get('user-agent')?.slice(0, 255) ?? null;
  await prisma.pushSubscription.upsert({
    where: { endpoint },
    update: { userId: req.user!.id, p256dh: keys.p256dh, auth: keys.auth, userAgent },
    create: { userId: req.user!.id, endpoint, p256dh: keys.p256dh, auth: keys.auth, userAgent },
  });
  res.status(201).json({ ok: true, devices: await prisma.pushSubscription.count({ where: { userId: req.user!.id } }) });
});

pushRouter.post('/unsubscribe', async (req, res) => {
  const { endpoint } = z.object({ endpoint: z.string().max(700) }).parse(req.body);
  await prisma.pushSubscription.deleteMany({ where: { endpoint, userId: req.user!.id } });
  res.json({ ok: true });
});

/** "Send me a test notification", from the profile page. */
pushRouter.post('/test', rateLimit({ windowMs: 60_000, max: 3, key: (r) => `push-test:${r.user?.id}` }), async (req, res) => {
  const sent = await sendPush(req.user!.id, {
    title: 'بلّغ: الإشعارات تعمل ✓',
    body: 'هكذا ستصلك أخبار بلاغاتك ورسائل الجهة المختصة، حتى والموقع مغلق.',
    url: '/app/notifications',
    tag: 'test',
  });
  res.json({ sent });
});
