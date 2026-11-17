import { resolveNotificationPrefs, type NotificationPrefs } from '@balligh/shared';
import bcrypt from 'bcryptjs';
import { createHash, hkdfSync, randomBytes, randomUUID, scrypt, timingSafeEqual } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { config, isProduction } from '../config.ts';
import { prisma } from '../db.ts';
import type { OrgRole, UserRole } from '../generated/prisma/client.ts';
import { HttpError } from './errors.ts';

export const SESSION_COOKIE = 'balligh_session';
/**
 * A session ends after this much inactivity (login is asked again on the next visit); while the
 * user is active it renews itself, so it never cuts them off in the middle of work.
 */
export const SESSION_IDLE_MINUTES = 30;
const RENEW_AFTER_MINUTES = 5;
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
  /** false for accounts created with Google that never set a password of their own. */
  hasPassword: boolean;
  googleLinked: boolean;
  /** A new email waiting for its owner to confirm it. */
  pendingEmail: string | null;
  /** Two-step sign-in is on for this account. */
  twoFactor: boolean;
  /**
   * Staff (admin, reviewer, organization admin) on a server that requires two-step sign-in, without it
   * yet: the session carries no staff powers (role USER, no memberships) until they turn it on.
   */
  twoFactorSetupRequired: boolean;
};

declare module 'express-serve-static-core' {
  interface Request {
    user?: SessionUser;
  }
}

/**
 * Passwords: scrypt, built into Node, run on the thread pool so a crowd signing in never blocks the
 * server (the load test showed pure-JS bcrypt queueing every request behind each login).
 * Parameters follow OWASP's scrypt equivalents (N=2^14, r=8, p=5): about 16 MB per hash.
 * Format: scrypt$N$r$p$salt$hash (base64url). Older bcrypt hashes still verify and are upgraded on sign-in.
 */
const SCRYPT = { N: 2 ** 14, r: 8, p: 5, keylen: 64 };
const SCRYPT_PREFIX = ['scrypt', SCRYPT.N, SCRYPT.r, SCRYPT.p].join('$') + '$';

function scryptAsync(pw: string, salt: Buffer, o: { N: number; r: number; p: number }, keylen: number) {
  return new Promise<Buffer>((resolve, reject) => {
    scrypt(pw, salt, keylen, { N: o.N, r: o.r, p: o.p, maxmem: 256 * o.N * o.r }, (err, key) => (err ? reject(err) : resolve(key)));
  });
}

export async function hashPassword(password: string) {
  const salt = randomBytes(16);
  const key = await scryptAsync(password, salt, SCRYPT, SCRYPT.keylen);
  return SCRYPT_PREFIX + [salt.toString('base64url'), key.toString('base64url')].join('$');
}

export async function verifyPassword(password: string, hash: string) {
  if (hash.startsWith('scrypt$')) {
    const [, n, r, p, salt, expected] = hash.split('$');
    const want = Buffer.from(expected ?? '', 'base64url');
    if (!want.length) return false;
    const got = await scryptAsync(password, Buffer.from(salt, 'base64url'), { N: Number(n), r: Number(r), p: Number(p) }, want.length);
    return timingSafeEqual(got, want);
  }
  return bcrypt.compare(password, hash);
}

/** True for hashes made before the switch to scrypt (or with other settings): rehash after a good sign-in. */
export const needsRehash = (hash: string) => !hash.startsWith(SCRYPT_PREFIX);

/** Random token for links (email verification, password reset); only its SHA-256 is stored. */
export function createOneTimeToken() {
  const token = randomBytes(32).toString('base64url');
  return { token, tokenHash: sha256(token) };
}
export const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');

/**
 * `issuedAt` (seconds): used right after ending every older session, so this new one is dated exactly at
 * the cut-off second and survives it while everything issued before is refused.
 */
export function setSessionCookie(res: Response, userId: number, remember = false, issuedAt?: number) {
  // jwtid: each session has its own id, so logging out can revoke exactly this session (see revokeSession).
  // rem: a "remember me" session (API only; the web app always uses short sessions).
  const token = jwt.sign({ sub: String(userId), rem: remember, ...(issuedAt ? { iat: issuedAt } : {}) }, config.JWT_SECRET, {
    expiresIn: remember ? `${REMEMBER_DAYS}d` : `${SESSION_IDLE_MINUTES}m`,
    jwtid: randomUUID(),
  });
  res.cookie(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: isProduction,
    sameSite: 'lax',
    path: '/',
    // Short sessions: a browser-session cookie (gone when the browser closes) that also expires on the server.
    maxAge: remember ? REMEMBER_DAYS * 24 * 3600 * 1000 : undefined,
  });
}

// ───────── Between the password and the code ─────────

/**
 * After a correct password on an account with two-step sign-in, the browser gets this short-lived,
 * signed note instead of a session. It is signed with its own key (derived from JWT_SECRET), so it can
 * never pass for a session cookie, and it only lets its holder try codes for five minutes.
 */
export const MFA_COOKIE = 'balligh_mfa';
const MFA_MINUTES = 5;
const mfaKey = Buffer.from(hkdfSync('sha256', config.JWT_SECRET, 'balligh', 'mfa-pending', 32)).toString('hex');

export function setMfaCookie(res: Response, userId: number, remember = false, next?: string) {
  const token = jwt.sign({ sub: String(userId), rem: remember, next }, mfaKey, { expiresIn: `${MFA_MINUTES}m`, audience: 'mfa' });
  res.cookie(MFA_COOKIE, token, { httpOnly: true, secure: isProduction, sameSite: 'lax', path: '/api/v1/auth', maxAge: MFA_MINUTES * 60_000 });
}

export function readMfaCookie(req: Request): { userId: number; remember: boolean; next?: string } | null {
  const token = req.cookies?.[MFA_COOKIE];
  if (!token) return null;
  try {
    const p = jwt.verify(token, mfaKey, { audience: 'mfa' }) as { sub: string; rem?: boolean; next?: string };
    return { userId: Number(p.sub), remember: !!p.rem, next: p.next };
  } catch {
    return null;
  }
}

export function clearMfaCookie(res: Response) {
  res.clearCookie(MFA_COOKIE, { httpOnly: true, secure: isProduction, sameSite: 'lax', path: '/api/v1/auth' });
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
    // Immediate, even if the token was already retired with a grace minute.
    await prisma.revokedSession.upsert({ where: { jti: payload.jti }, update: { createdAt: new Date() }, create: { jti: payload.jti, expiresAt } });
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
  const memberships = user.memberships
    .filter((m) => m.status === 'ACTIVE' && m.organization.status === 'ACTIVE')
    .map((m) => ({ organizationId: m.organizationId, organizationName: m.organization.name, role: m.role }));
  const isStaff = user.role === 'ADMIN' || memberships.length > 0;
  // Staff powers are the keys to everyone's reports: without the second step they are simply not granted.
  const setupRequired = config.STAFF_2FA === 'required' && isStaff && !user.totpEnabledAt;
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: setupRequired ? 'USER' : user.role,
    emailVerified: !!user.emailVerifiedAt,
    phone: user.phone,
    locale: user.locale,
    notificationPrefs: resolveNotificationPrefs(user.notificationPrefs),
    hasPassword: user.passwordSet,
    googleLinked: !!user.googleSub,
    pendingEmail: user.pendingEmail,
    twoFactor: !!user.totpEnabledAt,
    twoFactorSetupRequired: setupRequired,
    memberships: setupRequired ? [] : memberships,
  };
}

/** A cut-off one second ahead: every session issued before it (even this very second) ends. */
export function nextSecond() {
  const seconds = Math.floor(Date.now() / 1000) + 1;
  return { at: new Date(seconds * 1000), seconds };
}

/** Reads the session cookie (if any) and sets req.user. Never fails: bad cookies just mean "guest". */
export async function attachUser(req: Request, res: Response, next: NextFunction) {
  const token = req.cookies?.[SESSION_COOKIE];
  if (token) {
    try {
      const payload = jwt.verify(token, config.JWT_SECRET) as { sub: string; iat: number; exp: number; jti?: string; rem?: boolean };
      // A logged-out session stays dead even if someone kept a copy of the cookie.
      // A row takes effect at its createdAt: logout revokes at once; a renewed token keeps a minute of grace.
      const row = payload.jti ? await prisma.revokedSession.findUnique({ where: { jti: payload.jti }, select: { createdAt: true } }) : null;
      const revoked = row !== null && row.createdAt <= new Date();
      if (!revoked) req.user = (await loadSessionUser(Number(payload.sub), payload.iat)) ?? undefined;
      // Active user on a short session: renew it (sliding expiry) and retire the old token after a minute's
      // grace, so requests the page already sent with it in parallel still succeed.
      if (req.user && !payload.rem && Date.now() / 1000 - payload.iat > RENEW_AFTER_MINUTES * 60 && req.path !== '/auth/logout') {
        setSessionCookie(res, req.user.id, false);
        if (payload.jti) {
          await prisma.revokedSession.upsert({
            where: { jti: payload.jti },
            update: {},
            create: { jti: payload.jti, expiresAt: new Date(payload.exp * 1000), createdAt: new Date(Date.now() + 60_000) },
          });
        }
      }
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
