import {
  changeEmailSchema,
  changePasswordSchema,
  deleteAccountSchema,
  forgotPasswordSchema,
  loginSchema,
  notificationPrefsSchema,
  registerSchema,
  resetPasswordSchema,
  setPasswordSchema,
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
  needsRehash,
  nextSecond,
  requireAuth,
  revokeSession,
  SESSION_COOKIE,
  setMfaCookie,
  setSessionCookie,
  sha256,
  verifyPassword,
} from '../lib/auth.ts';
import { HttpError } from '../lib/errors.ts';
import { sendMail } from '../lib/mailer.ts';
import { linkOrigin } from '../lib/origin.ts';
import { deleteUserAccount } from '../services/deletion.ts';
import { rateLimit } from '../lib/rateLimit.ts';

export const authRouter = Router();

const VERIFY_HOURS = 48;
const RESET_MINUTES = 60;
// A real hash of a random password, so a login for an unknown email costs the same time as a real one.
const DUMMY_HASH = await hashPassword(randomBytes(16).toString('hex'));

const loginLimiter = rateLimit({ windowMs: 15 * 60_000, max: 10, key: (r) => `${r.ip}|${String(r.body?.email ?? '').toLowerCase()}` });
const mailLimiter = rateLimit({ windowMs: 60 * 60_000, max: 5 });

type TokenType = 'EMAIL_VERIFY' | 'PASSWORD_RESET' | 'EMAIL_CHANGE';

async function issueToken(userId: number, type: TokenType, minutes: number) {
  await prisma.userToken.deleteMany({ where: { userId, type, usedAt: null } });
  const { token, tokenHash } = createOneTimeToken();
  await prisma.userToken.create({ data: { userId, type, tokenHash, expiresAt: new Date(Date.now() + minutes * 60_000) } });
  return token;
}

async function consumeToken(token: string, type: TokenType) {
  const record = await prisma.userToken.findUnique({ where: { tokenHash: sha256(token) } });
  if (!record || record.type !== type || record.usedAt || record.expiresAt < new Date()) {
    throw HttpError.badRequest('auth.invalidToken');
  }
  await prisma.userToken.update({ where: { id: record.id }, data: { usedAt: new Date() } });
  return record.userId;
}

async function sendVerification(user: { id: number; email: string; name: string }, origin: string) {
  const token = await issueToken(user.id, 'EMAIL_VERIFY', VERIFY_HOURS * 60);
  const link = `${origin}/verify-email?token=${token}`;
  await sendMail({ to: user.email, subject: 'تأكيد بريدك في بلّغ', text: `مرحباً ${user.name}، افتح الرابط لتأكيد بريدك.`, link });
}

/** Create an account, sign in, and email a verification link. */
authRouter.post('/register', mailLimiter, async (req, res) => {
  const input = registerSchema.parse(req.body);
  if (await prisma.user.findUnique({ where: { email: input.email } })) throw HttpError.conflict('auth.emailTaken');

  const user = await prisma.user.create({
    data: { name: input.name, email: input.email, phone: input.phone || null, passwordHash: await hashPassword(input.password) },
  });
  await sendVerification(user, linkOrigin(req));
  setSessionCookie(res, user.id);
  res.status(201).json({ user: await loadSessionUser(user.id) });
});

authRouter.post('/login', loginLimiter, async (req, res) => {
  const input = loginSchema.parse(req.body);
  const user = await prisma.user.findUnique({ where: { email: input.email } });
  const ok = await verifyPassword(input.password, user?.passwordHash ?? DUMMY_HASH);
  if (!user || !ok) throw HttpError.unauthorized('auth.invalidCredentials');
  if (user.status !== 'ACTIVE') throw HttpError.forbidden('auth.suspended');

  // An older (bcrypt) hash is replaced with scrypt now that we know the password.
  const rehash = needsRehash(user.passwordHash) ? { passwordHash: await hashPassword(input.password) } : {};
  // Two-step sign-in: the password was right, but the session waits for the code from the app.
  if (user.totpEnabledAt) {
    if (rehash.passwordHash) await prisma.user.update({ where: { id: user.id }, data: rehash });
    setMfaCookie(res, user.id, input.remember);
    await audit(req, 'auth.mfaChallenge', 'User', user.id);
    res.json({ mfaRequired: true });
    return;
  }
  await prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date(), ...rehash } });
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
  if (!user.emailVerifiedAt) await sendVerification(user, linkOrigin(req));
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
      link: `${linkOrigin(req)}/reset-password?token=${token}`,
    });
  }
  res.json({ ok: true });
});

authRouter.post('/reset-password', async (req, res) => {
  const { token, password } = resetPasswordSchema.parse(req.body);
  const userId = await consumeToken(token, 'PASSWORD_RESET');
  // Every existing session ends: whoever had the old password is signed out.
  await prisma.user.update({ where: { id: userId }, data: { passwordHash: await hashPassword(password), passwordSet: true, passwordChangedAt: new Date() } });
  await prisma.userToken.deleteMany({ where: { userId, type: 'PASSWORD_RESET' } });
  await audit(req, 'auth.passwordReset', 'User', userId);
  res.json({ ok: true });
});

authRouter.patch('/profile', requireAuth, async (req, res) => {
  const input = updateProfileSchema.parse(req.body);
  const before = await prisma.user.findUniqueOrThrow({ where: { id: req.user!.id }, select: { phone: true } });
  const phone = input.phone || null;
  await prisma.user.update({
    where: { id: req.user!.id },
    // A new number has to be verified again before text messages go to it.
    data: { name: input.name, phone, ...(phone !== before.phone ? { phoneVerifiedAt: null } : {}), ...(input.locale ? { locale: input.locale } : {}) },
  });
  res.json({ user: await loadSessionUser(req.user!.id) });
});

authRouter.post('/change-password', requireAuth, async (req, res) => {
  const input = changePasswordSchema.parse(req.body);
  const user = await prisma.user.findUniqueOrThrow({ where: { id: req.user!.id } });
  if (!user.passwordSet) throw HttpError.badRequest('auth.setPasswordFirst');
  if (!(await verifyPassword(input.currentPassword, user.passwordHash))) {
    throw HttpError.badRequest('auth.wrongCurrentPassword');
  }
  // Other sessions end; this one continues with a fresh cookie.
  await prisma.user.update({ where: { id: user.id }, data: { passwordHash: await hashPassword(input.newPassword), passwordChangedAt: new Date() } });
  setSessionCookie(res, user.id, false);
  await audit(req, 'auth.passwordChanged', 'User', user.id);
  res.json({ ok: true });
});

/** A first password for an account created with Google (no current password to give). */
authRouter.post('/set-password', requireAuth, async (req, res) => {
  const { newPassword } = setPasswordSchema.parse(req.body);
  const user = await prisma.user.findUniqueOrThrow({ where: { id: req.user!.id }, select: { passwordSet: true } });
  if (user.passwordSet) throw HttpError.conflict('auth.passwordAlreadySet');
  await prisma.user.update({ where: { id: req.user!.id }, data: { passwordHash: await hashPassword(newPassword), passwordSet: true } });
  await audit(req, 'auth.passwordSet', 'User', req.user!.id);
  res.json({ user: await loadSessionUser(req.user!.id) });
});

/**
 * Changing the account email, the safe way:
 *  1. the current password proves it is the owner (not someone at an unlocked computer);
 *  2. nothing changes until the link sent to the NEW address is opened (proves that inbox is theirs);
 *  3. the OLD address is told at once, so a stolen session cannot quietly take the account;
 *  4. once applied, every session ends: sign in again with the new email.
 */
authRouter.post('/email/change', requireAuth, mailLimiter, async (req, res) => {
  const { newEmail, password } = changeEmailSchema.parse(req.body);
  const user = await prisma.user.findUniqueOrThrow({ where: { id: req.user!.id } });
  if (!user.passwordSet) throw HttpError.badRequest('auth.setPasswordFirst');
  if (!(await verifyPassword(password, user.passwordHash))) throw HttpError.badRequest('auth.wrongCurrentPassword');
  if (newEmail === user.email) throw HttpError.badRequest('auth.sameEmail');
  if (await prisma.user.findUnique({ where: { email: newEmail } })) throw HttpError.conflict('auth.emailTaken');

  await prisma.user.update({ where: { id: user.id }, data: { pendingEmail: newEmail } });
  const token = await issueToken(user.id, 'EMAIL_CHANGE', 60);
  await sendMail({
    to: newEmail, subject: 'أكّد بريدك الجديد في بلّغ',
    text: `مرحباً ${user.name}، طلبت أن يصبح هذا البريد بريد حسابك في بلّغ. افتح الرابط خلال ساعة لتأكيد التغيير. إن لم تطلب ذلك فتجاهل الرسالة.`,
    link: `${linkOrigin(req)}/confirm-email?token=${token}`,
  });
  await sendMail({
    to: user.email, subject: 'طلب تغيير بريد حسابك في بلّغ',
    text: `مرحباً ${user.name}، طُلب تغيير بريد حسابك إلى ${newEmail}. لن يتغير شيء حتى يُفتح رابط التأكيد في البريد الجديد. إن لم تكن أنت، فغيّر كلمة المرور فوراً واخرج من كل الأجهزة.`,
    link: `${linkOrigin(req)}/app/profile`,
  });
  await audit(req, 'auth.emailChangeRequested', 'User', user.id, null, { to: newEmail });
  res.json({ user: await loadSessionUser(user.id) });
});

authRouter.delete('/email/change', requireAuth, async (req, res) => {
  await prisma.user.update({ where: { id: req.user!.id }, data: { pendingEmail: null } });
  await prisma.userToken.deleteMany({ where: { userId: req.user!.id, type: 'EMAIL_CHANGE', usedAt: null } });
  res.json({ user: await loadSessionUser(req.user!.id) });
});

/** Opened from the link in the new inbox (signed in or not). */
authRouter.post('/email/confirm', async (req, res) => {
  const { token } = tokenSchema.parse(req.body);
  const userId = await consumeToken(token, 'EMAIL_CHANGE');
  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
  if (!user.pendingEmail) throw HttpError.badRequest('auth.invalidToken');
  if (await prisma.user.findUnique({ where: { email: user.pendingEmail } })) throw HttpError.conflict('auth.emailTaken');
  const oldEmail = user.email;
  await prisma.user.update({
    where: { id: userId },
    data: { email: user.pendingEmail, pendingEmail: null, emailVerifiedAt: new Date(), sessionsRevokedAt: nextSecond().at },
  });
  await sendMail({
    to: oldEmail, subject: 'تغيّر بريد حسابك في بلّغ',
    text: `أصبح بريد حسابك في بلّغ ${user.pendingEmail}، وخرج الحساب من كل الأجهزة. إن لم تكن أنت، فتواصل معنا فوراً.`,
    link: `${config.WEB_ORIGIN}/contact`,
  });
  await audit(req, 'auth.emailChanged', 'User', userId, null, { from: oldEmail, to: user.pendingEmail });
  clearSessionCookie(res);
  res.json({ ok: true, email: user.pendingEmail });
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
  if (!user.passwordSet) throw HttpError.badRequest('auth.setPasswordFirst');
  if (!(await verifyPassword(password, user.passwordHash))) throw HttpError.badRequest('auth.wrongCurrentPassword');
  await deleteUserAccount(user.id); // refuses platform admins and an organization's last manager
  await audit(req, 'auth.accountDeleted', 'User', user.id);
  clearSessionCookie(res);
  res.json({ ok: true });
});
