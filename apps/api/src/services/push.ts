/**
 * Web Push: a notification on the user's phone or computer even when the site is closed.
 * The browser's own push service (Google, Mozilla, Apple) delivers it for free; we sign each message
 * with our VAPID keys. Without keys (VAPID_* empty) push is simply off and nothing else changes.
 */
// web-push 4 is an ES module with named exports only (no default export).
import * as webpush from 'web-push';
import { config } from '../config.ts';
import { prisma } from '../db.ts';

// Push is off in tests (no keys), so a broken import would only show on the server, silently. Fail
// loudly instead, at load time: every test that touches notifications imports this file.
if (typeof webpush.sendNotification !== 'function' || typeof webpush.setVapidDetails !== 'function') {
  throw new Error('web-push: unexpected module shape (check the import after an upgrade)');
}

export type PushMessage = { title: string; body: string; url: string; tag?: string };

export const pushEnabled = () => !!(config.VAPID_PUBLIC_KEY && config.VAPID_PRIVATE_KEY);

/** In tests, messages are kept here instead of being sent. */
export const pushOutbox: { userId: number; endpoint: string; message: PushMessage }[] = [];

let configured = false;
function ensureConfigured() {
  if (configured) return;
  webpush.setVapidDetails(config.VAPID_SUBJECT, config.VAPID_PUBLIC_KEY, config.VAPID_PRIVATE_KEY);
  configured = true;
}

/**
 * Sends to every device of the user. A device the push service no longer knows (404/410: the user
 * uninstalled, cleared data or revoked permission) is removed. Never throws.
 */
export async function sendPush(userId: number, message: PushMessage): Promise<number> {
  const subs = await prisma.pushSubscription.findMany({ where: { userId } });
  if (!subs.length) return 0;
  if (config.NODE_ENV === 'test') {
    for (const s of subs) pushOutbox.push({ userId, endpoint: s.endpoint, message });
    return subs.length;
  }
  if (!pushEnabled()) return 0;
  ensureConfigured();
  let delivered = 0;
  await Promise.all(subs.map(async (s) => {
    try {
      await webpush.sendNotification(
        { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
        JSON.stringify(message),
        { TTL: 24 * 3600, urgency: 'normal', topic: message.tag?.slice(0, 32).replace(/[^A-Za-z0-9_-]/g, '') || undefined },
      );
      delivered++;
      await prisma.pushSubscription.update({ where: { id: s.id }, data: { lastUsedAt: new Date() } });
    } catch (err) {
      const status = (err as { statusCode?: number }).statusCode;
      if (status === 404 || status === 410) await prisma.pushSubscription.delete({ where: { id: s.id } }).catch(() => undefined);
      else console.error('push failed', status ?? err);
    }
  }));
  return delivered;
}
