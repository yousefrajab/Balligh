/**
 * "Continue with Google" — OAuth 2.0 / OpenID Connect, authorization-code flow with PKCE, done entirely
 * on the server. The page loads no Google script (the strict Content Security Policy stays as it is):
 * the button is a plain link to /auth/google/start, Google sends the user back to /auth/google/callback,
 * and the server swaps the one-time code for Google's ID token over HTTPS.
 *
 * Accounts:
 *  - a Google account already linked → signs in;
 *  - an existing Balligh account with the same (Google-verified) email → linked, then signs in. If that
 *    account's email was never verified, someone else may have registered it: its password is wiped and
 *    its sessions ended, so only the real owner keeps access ("pre-account takeover" protection);
 *  - otherwise a new account is created, with the email already verified and no password of its own.
 */
import { Router, type Response } from 'express';
import { createHash, randomBytes } from 'node:crypto';
import jwt from 'jsonwebtoken';
import { config, isProduction } from '../config.ts';
import { prisma } from '../db.ts';
import { audit } from '../lib/audit.ts';
import { hashPassword, loadSessionUser, nextSecond, requireAuth, setMfaCookie, setSessionCookie } from '../lib/auth.ts';
import { HttpError } from '../lib/errors.ts';
import { rateLimit } from '../lib/rateLimit.ts';

export const googleRouter = Router();

const FLOW_COOKIE = 'balligh_oauth';
const AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';

export const googleEnabled = () => Boolean(config.GOOGLE_CLIENT_ID && config.GOOGLE_CLIENT_SECRET);
const redirectUri = () => `${config.WEB_ORIGIN}/api/v1/auth/google/callback`;
const b64url = (b: Buffer) => b.toString('base64url');
/** Only paths inside the site (never another site) after signing in. */
const safeNext = (v: unknown) => (typeof v === 'string' && v.startsWith('/') && !v.startsWith('//') && !v.startsWith('/\\') ? v : '/app');

type Flow = { state: string; verifier: string; mode: 'login' | 'link'; next: string; remember: boolean; uid?: number };

export type GoogleProfile = { sub: string; email: string; emailVerified: boolean; name: string };

/** Swaps the code for tokens. Exported so tests can replace it. */
export const google = {
  async exchange(code: string, verifier: string): Promise<GoogleProfile> {
    const res = await fetch(TOKEN_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code, code_verifier: verifier, client_id: config.GOOGLE_CLIENT_ID, client_secret: config.GOOGLE_CLIENT_SECRET,
        redirect_uri: redirectUri(), grant_type: 'authorization_code',
      }),
      signal: AbortSignal.timeout(10_000),
    });
    const body = (await res.json().catch(() => ({}))) as { id_token?: string; error?: string };
    if (!res.ok || !body.id_token) throw new Error(body.error ?? `token ${res.status}`);
    // The ID token came straight from Google over HTTPS (OpenID Connect §3.1.3.7), so its claims are
    // checked rather than its signature.
    const c = jwt.decode(body.id_token) as { iss?: string; aud?: string; exp?: number; sub?: string; email?: string; email_verified?: boolean; name?: string; given_name?: string } | null;
    if (!c || !['https://accounts.google.com', 'accounts.google.com'].includes(c.iss ?? '') || c.aud !== config.GOOGLE_CLIENT_ID
      || !c.exp || c.exp * 1000 < Date.now() || !c.sub || !c.email) throw new Error('invalid id token');
    return { sub: c.sub, email: c.email.toLowerCase(), emailVerified: c.email_verified === true, name: (c.name || c.given_name || c.email.split('@')[0]).slice(0, 80) };
  },
};

function setFlow(res: Response, flow: Flow) {
  res.cookie(FLOW_COOKIE, jwt.sign(flow, config.JWT_SECRET, { expiresIn: '10m' }), {
    // Lax: sent when Google redirects back (a top-level navigation), never on cross-site requests.
    httpOnly: true, secure: isProduction, sameSite: 'lax', path: '/api/v1/auth/google', maxAge: 10 * 60_000,
  });
}

googleRouter.get('/providers', (_req, res) => {
  res.json({ google: googleEnabled() });
});

const startLimiter = rateLimit({ windowMs: 60_000, max: 20 });

/** Starts the flow: mode=login (from the login/register pages) or mode=link (from the profile). */
googleRouter.get('/start', startLimiter, (req, res) => {
  if (!googleEnabled()) { res.redirect('/login?oauth=unavailable'); return; }
  const mode = req.query.mode === 'link' ? 'link' : 'login';
  if (mode === 'link' && !req.user) { res.redirect('/login?next=/app/profile'); return; }
  const verifier = b64url(randomBytes(32));
  const flow: Flow = { state: b64url(randomBytes(16)), verifier, mode, next: safeNext(req.query.next), remember: req.query.remember === '1', uid: req.user?.id };
  setFlow(res, flow);
  const url = new URL(AUTH_URL);
  url.search = new URLSearchParams({
    client_id: config.GOOGLE_CLIENT_ID, redirect_uri: redirectUri(), response_type: 'code', scope: 'openid email profile',
    state: flow.state, code_challenge: b64url(createHash('sha256').update(verifier).digest()), code_challenge_method: 'S256',
    prompt: 'select_account', access_type: 'online',
  }).toString();
  res.redirect(url.toString());
});

googleRouter.get('/callback', async (req, res) => {
  const raw = req.cookies?.[FLOW_COOKIE];
  res.clearCookie(FLOW_COOKIE, { path: '/api/v1/auth/google' });
  let flow: Flow;
  try { flow = jwt.verify(String(raw ?? ''), config.JWT_SECRET) as Flow; } catch { res.redirect('/login?oauth=expired'); return; }
  const fail = (code: string) => res.redirect(flow.mode === 'link' ? `/app/profile?google=${code}` : `/login?oauth=${code}`);
  if (req.query.error) { fail('cancelled'); return; }
  if (typeof req.query.state !== 'string' || req.query.state !== flow.state || typeof req.query.code !== 'string') { fail('failed'); return; }

  let g: GoogleProfile;
  try { g = await google.exchange(req.query.code, flow.verifier); } catch (err) {
    console.error('google sign-in failed', (err as Error).message);
    fail('failed');
    return;
  }
  if (!g.emailVerified) { fail('unverified'); return; }

  // ── Linking from the profile ──
  if (flow.mode === 'link') {
    if (!req.user || req.user.id !== flow.uid) { res.redirect('/login?next=/app/profile'); return; }
    const owner = await prisma.user.findUnique({ where: { googleSub: g.sub }, select: { id: true } });
    if (owner && owner.id !== req.user.id) { fail('taken'); return; }
    await prisma.user.update({ where: { id: req.user.id }, data: { googleSub: g.sub } });
    await audit(req, 'auth.googleLinked', 'User', req.user.id);
    res.redirect('/app/profile?google=linked');
    return;
  }

  // ── Signing in ──
  let user = await prisma.user.findUnique({ where: { googleSub: g.sub } });
  let created = false;
  let cutoff: ReturnType<typeof nextSecond> | null = null;
  if (!user) {
    const byEmail = await prisma.user.findUnique({ where: { email: g.email } });
    if (byEmail) {
      user = await prisma.user.update({
        where: { id: byEmail.id },
        data: byEmail.emailVerifiedAt
          ? { googleSub: g.sub }
          // Never verified: whoever registered it may not own the inbox. Google proves the owner; lock the rest out.
          : { googleSub: g.sub, emailVerifiedAt: new Date(), passwordHash: await hashPassword(b64url(randomBytes(24))), passwordSet: false, sessionsRevokedAt: (cutoff = nextSecond()).at },
      });
    } else {
      user = await prisma.user.create({
        data: { name: g.name, email: g.email, emailVerifiedAt: new Date(), googleSub: g.sub, passwordSet: false, passwordHash: await hashPassword(b64url(randomBytes(24))) },
      });
      created = true;
    }
  }
  if (user.status !== 'ACTIVE') { fail('suspended'); return; }
  // Google proves the email, not the second step: an account with an authenticator still needs its code.
  if (user.totpEnabledAt) {
    setMfaCookie(res, user.id, flow.remember, flow.next);
    await audit(req, 'auth.mfaChallenge', 'User', user.id, null, { via: 'google' });
    res.redirect(`/login?mfa=1`);
    return;
  }
  await prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
  setSessionCookie(res, user.id, flow.remember, cutoff?.seconds);
  req.user = (await loadSessionUser(user.id)) ?? undefined;
  await audit(req, created ? 'auth.googleRegister' : 'auth.googleLogin', 'User', user.id);
  res.redirect(created ? '/app?welcome=1' : flow.next);
});

/** Unlinking would leave a Google-only account with no way in: a password must exist first. */
googleRouter.delete('/', requireAuth, async (req, res) => {
  const u = await prisma.user.findUniqueOrThrow({ where: { id: req.user!.id }, select: { passwordSet: true } });
  if (!u.passwordSet) throw HttpError.badRequest('auth.setPasswordFirst');
  await prisma.user.update({ where: { id: req.user!.id }, data: { googleSub: null } });
  await audit(req, 'auth.googleUnlinked', 'User', req.user!.id);
  res.json({ user: await loadSessionUser(req.user!.id) });
});
