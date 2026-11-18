import type { NextFunction, Request, Response } from 'express';
import { prisma } from '../db.ts';
import { config, isProduction } from '../config.ts';

/**
 * The site address to put in a link we email to the person making the request (verify email, reset
 * password, confirm a new email): the address they are using right now, so a link requested from a
 * phone opens on that phone.
 *
 * Only trusted addresses are used — never whatever a request claims — or an attacker could ask for a
 * password reset that points to their own site ("host header poisoning"):
 *  - always: WEB_ORIGIN and the comma-separated EXTRA_WEB_ORIGINS;
 *  - in development only: localhost and private network addresses (192.168.x.x, 10.x.x.x, 172.16-31.x.x),
 *    which is how `npm run dev:phone` is opened from a phone on the same Wi-Fi.
 * Anything else falls back to WEB_ORIGIN.
 */
const PRIVATE = /^https?:\/\/(localhost|127\.0\.0\.1|10\.\d{1,3}\.\d{1,3}\.\d{1,3}|192\.168\.\d{1,3}\.\d{1,3}|172\.(1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3})(:\d{2,5})?$/;

/** A free Cloudflare quick tunnel to this PC (`npm run share`), trusted in development only. */
const TUNNEL = /^https:\/\/[a-z0-9-]+\.trycloudflare\.com$/;

export function isTrustedOrigin(origin: string) {
  const extra = (process.env.EXTRA_WEB_ORIGINS ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  return origin === config.WEB_ORIGIN || extra.includes(origin) || (!isProduction && (PRIVATE.test(origin) || TUNNEL.test(origin)));
}

export function linkOrigin(req: Request) {
  const origin = req.get('origin');
  return origin && isTrustedOrigin(origin) ? origin : config.WEB_ORIGIN;
}

// ───────── Where to point a person's notification links ─────────

const LOCAL = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/;

/** The page address a request came from (Origin on writes, Referer on reads), if any. */
export function requestOrigin(req: Request) {
  const origin = req.get('origin');
  if (origin) return origin;
  try { return new URL(req.get('referer') ?? '').origin; } catch { return null; }
}

/**
 * A notification is not an answer to a request, so it cannot use linkOrigin(req). Instead we remember
 * the last address each person used the site from that OTHER devices can reach — the phone address in
 * development (https://192.168.x.x:5174), a shared link, the real domain — and point their email,
 * Telegram and push links there. "localhost" is never remembered: from Gmail on a phone it is an error.
 */
const seen = new Map<number, string>();
export function rememberLinkOrigin(req: Request, _res: Response, next: NextFunction) {
  const user = req.user;
  const origin = user ? requestOrigin(req) : null;
  if (user && origin && origin !== seen.get(user.id) && !LOCAL.test(origin) && isTrustedOrigin(origin)) {
    seen.set(user.id, origin);
    void prisma.user.update({ where: { id: user.id }, data: { linkOrigin: origin } }).catch(() => {});
  }
  next();
}

/** The base for a person's notification links: their remembered address if still trusted, else WEB_ORIGIN. */
export const notificationOrigin = (linkOrigin: string | null | undefined) =>
  (linkOrigin && isTrustedOrigin(linkOrigin) ? linkOrigin : config.WEB_ORIGIN);
