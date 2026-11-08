import {
  changePasswordSchema,
  deleteAccountSchema,
  forgotPasswordSchema,
  loginSchema,
  notificationPrefsSchema,
  registerSchema,
  resetPasswordSchema,
  tokenSchema,
  updateProfileSchema,
} from '@balligh/shared';
import { Router } from 'express';
import { randomBytes } from 'node:crypto';
import { config } from '../config.ts';
import { prisma } from '../db.ts';
import { audit } from '../lib/audit.ts';
import {
  clearSessionCookie,
  createOneTimeToken,
  hashPassword,
  loadSessionUser,
  requireAuth,
  revokeSession,
  SESSION_COOKIE,
  setSessionCookie,
  sha256,
  verifyPassword,
} from '../lib/auth.ts';
import { HttpError } from '../lib/errors.ts';
import { sendMail } from '../lib/mailer.ts';
import { rateLimit } from '../lib/rateLimit.ts';

export const authRouter = Router();

const VERIFY_HOURS = 48;
const RESET_MINUTES = 60;
// A real hash of a random password, so a login for an unknown email costs the same time as a real one.
const DUMMY_HASH = await hashPassword(randomBytes(16).toString('hex'));

const loginLimiter = rateLimit({ windowMs: 15 * 60_000, max: 10, key: (r) => `${r.ip}|${String(r.body?.email ?? '').toLowerCase()}` });
const mailLimiter = rateLimit({ windowMs: 60 * 60_000, max: 5 });

async function issueToken(userId: number, type: 'EMAIL_VERIFY' | 'PASSWORD_RESET', minutes: number) {
  await prisma.userToken.deleteMany({ where: { userId, type, usedAt: null } });
  const { token, tokenHash } = createOneTimeToken();
  await prisma.userToken.create({ data: { userId, type, tokenHash, expiresAt: new Date(Date.now() + minutes * 60_000) } });
  return token;
}

async function consumeToken(token: string, type: 'EMAIL_VERIFY' | 'PASSWORD_RESET') {
  const record = await prisma.userToken.findUnique({ where: { tokenHash: sha256(token) } });
  if (!record || record.type !== type || record.usedAt || record.expiresAt < new Date()) {
    throw HttpError.badRequest('auth.invalidToken');
  }
  await prisma.userToken.update({ where: { id: record.id }, data: { usedAt: new Date() } });
  return record.userId;
}

async function sendVerification(user: { id: number; email: string; name: string }) {
  const token = await issueToken(user.id, 'EMAIL_VERIFY', VERIFY_HOURS * 60);
  const link = `${config.WEB_ORIGIN}/verify-email?token=${token}`;
  await sendMail({ to: user.email, subject: 'تأكيد بريدك في بلّغ', text: `مرحباً ${user.name}، افتح الرابط لتأكيد بريدك.`, link });
}

/** Create an account, sign in, and email a verification link. */
authRouter.post('/register', mailLimiter, async (req, res) => {
  const input = registerSchema.parse(req.body);
  if (await prisma.user.findUnique({ where: { email: input.email } })) throw HttpError.conflict('auth.emailTaken');

  const user = await prisma.user.create({
    data: { name: input.name, email: input.email, phone: input.phone || null, passwordHash: await hashPassword(input.password) },
  });
  await sendVerification(user);
  setSessionCookie(res, user.id);
  res.status(201).json({ user: await loadSessionUser(user.id) });
});

authRouter.post('/login', loginLimiter, async (req, res) => {
  const input = loginSchema.parse(req.body);
  const user = await prisma.user.findUnique({ where: { email: input.email } });
  const ok = await verifyPassword(input.password, user?.passwordHash ?? DUMMY_HASH);
  if (!user || !ok) throw HttpError.unauthorized('auth.invalidCredentials');
  if (user.status !== 'ACTIVE') throw HttpError.forbidden('auth.suspended');

  await prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
  setSessionCookie(res, user.id, input.remember);
  req.user = (await loadSessionUser(user.id)) ?? undefined;
  await audit(req, 'auth.login', 'User', user.id);
  res.json({ user: req.user });
});

authRouter.post('/logout', async (req, res) => {
  await revokeSession(req.cookies?.[SESSION_COOKIE]);
  if (req.user) await audit(req, 'auth.logout', 'User', req.user.id);
  clearSessionCookie(res);
  res.status(204).end();
});

/** Sign out everywhere (e.g. a lost phone): every session of this account ends, this one included. */
authRouter.post('/logout-all', requireAuth, async (req, res) => {
  await prisma.user.update({ where: { id: req.user!.id }, data: { sessionsRevokedAt: new Date() } });
  await revokeSession(req.cookies?.[SESSION_COOKIE]);
  await audit(req, 'auth.logoutAll', 'User', req.user!.id);
  clearSessionCookie(res);
  res.status(204).end();
});

/** The signed-in user, or null for guests (the web app calls this on load). */
authRouter.get('/me', (req, res) => {
  res.json({ user: req.user ?? null });
});

authRouter.post('/verify-email', async (req, res) => {
  const { token } = tokenSchema.parse(req.body);
  const userId = await consumeToken(token, 'EMAIL_VERIFY');
  await prisma.user.update({ where: { id: userId }, data: { emailVerifiedAt: new Date() } });
  res.json({ ok: true });
});

authRouter.post('/resend-verification', requireAuth, mailLimiter, async (req, res) => {
  const user = await prisma.user.findUniqueOrThrow({ where: { id: req.user!.id } });
  if (!user.emailVerifiedAt) await sendVerification(user);
  res.json({ ok: true });
});

/** Always answers the same way, so it cannot be used to find out which emails have accounts. */
authRouter.post('/forgot-password', mailLimiter, async (req, res) => {
  const { email } = forgotPasswordSchema.parse(req.body);
  const user = await prisma.user.findUnique({ where: { email } });
  if (user && user.status === 'ACTIVE') {
    const token = await issueToken(user.id, 'PASSWORD_RESET', RESET_MINUTES);
    await sendMail({
      to: user.email,
      subject: 'إعادة تعيين كلمة المرور في بلّغ',
      text: `مرحباً ${user.name}، الرابط صالح لمدة ساعة.`,
      link: `${config.WEB_ORIGIN}/reset-password?token=${token}`,
    });
  }
  res.json({ ok: true });
});

authRouter.post('/reset-password', async (req, res) => {
  const { token, password } = resetPasswordSchema.parse(req.body);
  const userId = await consumeToken(token, 'PASSWORD_RESET');
  // Every existing session ends: whoever had the old password is signed out.
  await prisma.user.update({ where: { id: userId }, data: { passwordHash: await hashPassword(password), passwordChangedAt: new Date() } });
  await prisma.userToken.deleteMany({ where: { userId, type: 'PASSWORD_RESET' } });
  await audit(req, 'auth.passwordReset', 'User', userId);
  res.json({ ok: true });
});

authRouter.patch('/profile', requireAuth, async (req, res) => {
  const input = updateProfileSchema.parse(req.body);
  await prisma.user.update({
    where: { id: req.user!.id },
    data: { name: input.name, phone: input.phone || null, ...(input.locale ? { locale: input.locale } : {}) },
  });
  res.json({ user: await loadSessionUser(req.user!.id) });
});

authRouter.post('/change-password', requireAuth, async (req, res) => {
  const input = changePasswordSchema.parse(req.body);
  const user = await prisma.user.findUniqueOrThrow({ where: { id: req.user!.id } });
  if (!(await verifyPassword(input.currentPassword, user.passwordHash))) {
    throw HttpError.badRequest('auth.wrongCurrentPassword');
  }
  // Other sessions end; this one continues with a fresh cookie.
  await prisma.user.update({ where: { id: user.id }, data: { passwordHash: await hashPassword(input.newPassword), passwordChangedAt: new Date() } });
  setSessionCookie(res, user.id, true);
  await audit(req, 'auth.passwordChanged', 'User', user.id);
  res.json({ ok: true });
});

authRouter.put('/notification-prefs', requireAuth, async (req, res) => {
  const prefs = notificationPrefsSchema.parse(req.body);
  await prisma.user.update({ where: { id: req.user!.id }, data: { notificationPrefs: prefs } });
  res.json({ user: await loadSessionUser(req.user!.id) });
});

/**
 * Deletes the account (SPEC page 23). Personal data goes; reports stay as anonymous records, since an
 * organization may already be acting on them. Refused for platform admins and for the last manager of an
 * organization, who would leave it without anyone able to run it.
 */
authRouter.post('/delete-account', requireAuth, async (req, res) => {
  const { password } = deleteAccountSchema.parse(req.body);
  const user = await prisma.user.findUniqueOrThrow({ where: { id: req.user!.id } });
  if (!(await verifyPassword(password, user.passwordHash))) throw HttpError.badRequest('auth.wrongCurrentPassword');
  if (user.role === 'ADMIN') throw HttpError.conflict('auth.adminCannotDelete');
  const managed = await prisma.organizationMember.findMany({ where: { userId: user.id, role: 'ORG_ADMIN', status: 'ACTIVE' }, select: { organizationId: true } });
  for (const { organizationId } of managed) {
    const others = await prisma.organizationMember.count({ where: { organizationId, role: 'ORG_ADMIN', status: 'ACTIVE', userId: { not: user.id } } });
    if (others === 0) throw HttpError.conflict('auth.lastOrgAdmin');
  }
  await audit(req, 'auth.accountDeleted', 'User', user.id);
  // Reports, notes and messages keep their content with the author set to null (onDelete: SetNull);
  // tokens, memberships, notifications and confirmations are removed with the user (onDelete: Cascade).
  await prisma.user.delete({ where: { id: user.id } });
  clearSessionCookie(res);
  res.json({ ok: true });
});
