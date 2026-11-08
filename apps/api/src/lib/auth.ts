import { resolveNotificationPrefs, type NotificationPrefs } from '@balligh/shared';
import bcrypt from 'bcryptjs';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { config, isProduction } from '../config.ts';
import { prisma } from '../db.ts';
import type { OrgRole, UserRole } from '../generated/prisma/client.ts';
import { HttpError } from './errors.ts';

export const SESSION_COOKIE = 'balligh_session';
const SESSION_DAYS = 1;
const REMEMBER_DAYS = 30;

export type SessionUser = {
  id: number;
  name: string;
  email: string;
  role: UserRole;
  emailVerified: boolean;
  phone: string | null;
  locale: string;
  notificationPrefs: NotificationPrefs;
  memberships: { organizationId: number; organizationName: string; role: OrgRole }[];
};

declare module 'express-serve-static-core' {
  interface Request {
    user?: SessionUser;
  }
}

export const hashPassword = (password: string) => bcrypt.hash(password, 12);
export const verifyPassword = (password: string, hash: string) => bcrypt.compare(password, hash);

/** Random token for links (email verification, password reset); only its SHA-256 is stored. */
export function createOneTimeToken() {
  const token = randomBytes(32).toString('base64url');
  return { token, tokenHash: sha256(token) };
}
export const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');

export function setSessionCookie(res: Response, userId: number, remember = false) {
  const days = remember ? REMEMBER_DAYS : SESSION_DAYS;
  // jwtid: each session has its own id, so logging out can revoke exactly this session (see revokeSession).
  const token = jwt.sign({ sub: String(userId) }, config.JWT_SECRET, { expiresIn: `${days}d`, jwtid: randomUUID() });
  res.cookie(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: isProduction,
    sameSite: 'lax',
    path: '/',
    maxAge: remember ? days * 24 * 3600 * 1000 : undefined, // session cookie unless "remember me"
  });
}

export function clearSessionCookie(res: Response) {
  res.clearCookie(SESSION_COOKIE, { httpOnly: true, secure: isProduction, sameSite: 'lax', path: '/' });
}

/**
 * Ends a session on the server, not only in the browser: its id is recorded until the token would
 * have expired anyway. Old rows are cleaned up on the way.
 */
export async function revokeSession(token: string | undefined) {
  if (!token) return;
  try {
    const payload = jwt.verify(token, config.JWT_SECRET) as { jti?: string; exp?: number };
    if (!payload.jti || !payload.exp) return;
    const expiresAt = new Date(payload.exp * 1000);
    await prisma.revokedSession.upsert({ where: { jti: payload.jti }, update: {}, create: { jti: payload.jti, expiresAt } });
    await prisma.revokedSession.deleteMany({ where: { expiresAt: { lt: new Date() } } });
  } catch {
    /* already invalid: nothing to revoke */
  }
}

/**
 * The signed-in user, or null when the account is gone or suspended. With `issuedAt` (the session's JWT
 * "iat", in seconds), sessions created before the last password change are refused too: changing a
 * stolen password signs the thief out.
 */
export async function loadSessionUser(userId: number, issuedAt?: number): Promise<SessionUser | null> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    include: { memberships: { include: { organization: { select: { name: true, status: true } } } } },
  });
  if (!user || user.status !== 'ACTIVE') return null;
  // Sessions older than the last password change or "sign out of all devices" are refused.
  for (const cutoff of [user.passwordChangedAt, user.sessionsRevokedAt]) {
    if (issuedAt !== undefined && cutoff && issuedAt < Math.floor(cutoff.getTime() / 1000)) return null;
  }
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    emailVerified: !!user.emailVerifiedAt,
    phone: user.phone,
    locale: user.locale,
    notificationPrefs: resolveNotificationPrefs(user.notificationPrefs),
    memberships: user.memberships
      .filter((m) => m.status === 'ACTIVE' && m.organization.status === 'ACTIVE')
      .map((m) => ({ organizationId: m.organizationId, organizationName: m.organization.name, role: m.role })),
  };
}

/** Reads the session cookie (if any) and sets req.user. Never fails: bad cookies just mean "guest". */
export async function attachUser(req: Request, _res: Response, next: NextFunction) {
  const token = req.cookies?.[SESSION_COOKIE];
  if (token) {
    try {
      const payload = jwt.verify(token, config.JWT_SECRET) as { sub: string; iat: number; jti?: string };
      // A logged-out session stays dead even if someone kept a copy of the cookie.
      const revoked = payload.jti ? await prisma.revokedSession.findUnique({ where: { jti: payload.jti }, select: { jti: true } }) : null;
      if (!revoked) req.user = (await loadSessionUser(Number(payload.sub), payload.iat)) ?? undefined;
    } catch {
      /* expired or tampered: treat as guest */
    }
  }
  next();
}

/**
 * Writes must come from our own site. SameSite=Lax cookies already stop most cross-site requests; this
 * also refuses any state-changing request whose Origin is another site (defence in depth against CSRF).
 * Same-host requests are allowed, so the site works through the dev proxy and on the local network.
 */
export function sameOriginWrites(req: Request, _res: Response, next: NextFunction) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  const origin = req.get('origin');
  if (!origin) return next(); // non-browser clients (and same-origin navigations in some browsers)
  let host: string;
  try {
    host = new URL(origin).host;
  } catch {
    return next(HttpError.forbidden());
  }
  if (origin === config.WEB_ORIGIN || host === req.get('host') || host === req.get('x-forwarded-host')) return next();
  next(HttpError.forbidden());
}

export function requireAuth(req: Request, _res: Response, next: NextFunction) {
  if (!req.user) return next(HttpError.unauthorized());
  next();
}

export function requireAdmin(req: Request, _res: Response, next: NextFunction) {
  if (!req.user) return next(HttpError.unauthorized());
  if (req.user.role !== 'ADMIN') return next(HttpError.forbidden());
  next();
}

/** Reviewers and organization admins (and system admins, who can see everything). */
export function requireReviewer(req: Request, _res: Response, next: NextFunction) {
  if (!req.user) return next(HttpError.unauthorized());
  if (req.user.role !== 'ADMIN' && req.user.memberships.length === 0) return next(HttpError.forbidden());
  next();
}
