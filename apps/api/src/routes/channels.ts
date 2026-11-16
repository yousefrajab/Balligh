/**
 * The user's notification channels: what is connected (email, phone push, Telegram, SMS), linking and
 * unlinking, phone verification, a "send me a test" button, and the log of recent deliveries.
 */
import { phoneSchema } from '@balligh/shared';
import { Router, type Request, type Response } from 'express';
import { timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { config } from '../config.ts';
import { prisma } from '../db.ts';
import { audit } from '../lib/audit.ts';
import { requireAuth } from '../lib/auth.ts';
import { HttpError } from '../lib/errors.ts';
import { rateLimit } from '../lib/rateLimit.ts';
import { notify } from '../services/notifications.ts';
import { pushEnabled } from '../services/push.ts';
import { confirmPhone, smsEnabled, startPhoneVerification } from '../services/sms.ts';
import { createLinkUrl, handleUpdate, telegramEnabled } from '../services/telegram.ts';

export const channelsRouter = Router();
channelsRouter.use(requireAuth);

channelsRouter.get('/', async (req, res) => {
  const u = await prisma.user.findUniqueOrThrow({
    where: { id: req.user!.id },
    select: { email: true, emailVerifiedAt: true, phone: true, phoneVerifiedAt: true, telegramChatId: true, telegramLinkedAt: true, _count: { select: { pushSubscriptions: true } } },
  });
  res.json({
    email: { address: u.email, verified: !!u.emailVerifiedAt, live: !!config.SMTP_URL },
    push: { available: pushEnabled(), devices: u._count.pushSubscriptions },
    telegram: { available: telegramEnabled(), linked: !!u.telegramChatId, linkedAt: u.telegramLinkedAt, bot: config.TELEGRAM_BOT_USERNAME || null },
    // SMS works without a provider too (development): messages are then only logged.
    sms: { live: smsEnabled(), phone: u.phone, verified: !!u.phoneVerifiedAt },
  });
});

channelsRouter.post('/telegram/link', async (req, res) => {
  if (!telegramEnabled()) throw new HttpError(503, 'errors.telegramOff');
  res.json(await createLinkUrl(req.user!.id));
});

channelsRouter.delete('/telegram', async (req, res) => {
  await prisma.user.update({ where: { id: req.user!.id }, data: { telegramChatId: null, telegramLinkedAt: null } });
  res.json({ ok: true });
});

const codeLimiter = rateLimit({ windowMs: 60 * 60_000, max: 8, key: (r) => `phone|${r.user?.id ?? r.ip}` });

channelsRouter.post('/phone/send-code', codeLimiter, async (req, res) => {
  const { phone } = z.object({ phone: phoneSchema }).parse(req.body);
  const taken = await prisma.user.findFirst({ where: { phone, phoneVerifiedAt: { not: null }, NOT: { id: req.user!.id } }, select: { id: true } });
  if (taken) throw HttpError.conflict('errors.phoneTaken');
  res.json(await startPhoneVerification(req.user!.id, phone));
});

channelsRouter.post('/phone/verify', async (req, res) => {
  const { code } = z.object({ code: z.string().trim().regex(/^\d{6}$/, 'validation.otp') }).parse(req.body);
  await confirmPhone(req.user!.id, code);
  await audit(req, 'user.phoneVerified', 'User', req.user!.id);
  res.json({ ok: true });
});

channelsRouter.delete('/phone', async (req, res) => {
  await prisma.user.update({ where: { id: req.user!.id }, data: { phone: null, phoneVerifiedAt: null } });
  res.json({ ok: true });
});

const testLimiter = rateLimit({ windowMs: 60_000, max: 2, key: (r) => `test|${r.user?.id ?? r.ip}` });

/** Sends one message on every connected channel and reports what happened to each. */
channelsRouter.post('/test', testLimiter, async (req, res) => {
  res.json({ outcomes: await notify(req.user!.id, 'test', {}, { force: true }) });
});

channelsRouter.get('/deliveries', async (req, res) => {
  const rows = await prisma.notificationDelivery.findMany({
    where: { userId: req.user!.id }, orderBy: { createdAt: 'desc' }, take: 20,
    select: { id: true, type: true, channel: true, status: true, error: true, createdAt: true },
  });
  res.json({ deliveries: rows });
});

/**
 * Telegram webhook (production). Telegram signs nothing, so the secret token set with setWebhook is
 * compared in constant time; anything else is ignored with 200 so Telegram does not retry.
 */
export async function telegramWebhook(req: Request, res: Response) {
  const given = Buffer.from(String(req.headers['x-telegram-bot-api-secret-token'] ?? ''));
  const expected = Buffer.from(config.TELEGRAM_WEBHOOK_SECRET);
  if (!expected.length || given.length !== expected.length || !timingSafeEqual(given, expected)) {
    res.status(401).end();
    return;
  }
  await handleUpdate(req.body).catch((err) => console.error('Telegram update failed', err));
  res.json({ ok: true });
}
