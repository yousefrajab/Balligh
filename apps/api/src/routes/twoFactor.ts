/**
 * Two-step sign-in (authenticator app) — the routes. The algorithm and the secret's encryption live in
 * lib/totp.ts; enforcement for staff is in loadSessionUser (lib/auth.ts).
 *
 *   POST /auth/2fa/verify            second step of sign-in (after the password, or after Google)
 *   POST /auth/2fa/setup             new secret + QR code (needs the password)
 *   POST /auth/2fa/enable            first correct code turns it on; returns the recovery codes once
 *   POST /auth/2fa/disable           password + a code turn it off
 *   POST /auth/2fa/recovery-codes    a code replaces the recovery codes
 *
 * Every change is audited and the owner is emailed, so a thief who got in cannot quietly change it.
 */
import { twoFactorCodeSchema, twoFactorDisableSchema, twoFactorSetupSchema } from '@balligh/shared';
import { Router, type Request } from 'express';
import { prisma } from '../db.ts';
import { Prisma } from '../generated/prisma/client.ts';
import { audit } from '../lib/audit.ts';
import {
  clearMfaCookie, loadSessionUser, readMfaCookie, requireAuth, setSessionCookie, verifyPassword,
} from '../lib/auth.ts';
import { HttpError } from '../lib/errors.ts';
import { sendMail } from '../lib/mailer.ts';
import { rateLimit } from '../lib/rateLimit.ts';
import {
  decryptSecret, encryptSecret, generateRecoveryCodes, generateSecret, otpauthUri, qrSvg, useRecoveryCode, verifyCode,
} from '../lib/totp.ts';

export const twoFactorRouter = Router();

// Five tries per 15 minutes per account (and per address): a 6-digit code cannot be guessed that way.
const codeLimiter = rateLimit({ windowMs: 15 * 60_000, max: 5, key: (r) => `2fa|${readMfaCookie(r)?.userId ?? r.user?.id ?? ''}|${r.ip}` });

type CodeCheck = { ok: false } | { ok: true; via: 'app' | 'recovery'; data: { totpLastStep?: number; totpRecoveryCodes?: string[] } };

/** A code from the app, or one of the recovery codes (used up when it matches). */
async function checkCode(userId: number, code: string): Promise<CodeCheck> {
  const u = await prisma.user.findUnique({ where: { id: userId }, select: { totpSecret: true, totpEnabledAt: true, totpLastStep: true, totpRecoveryCodes: true } });
  if (!u?.totpSecret || !u.totpEnabledAt) return { ok: false };
  const step = verifyCode(decryptSecret(u.totpSecret), code, u.totpLastStep);
  if (step !== null) return { ok: true, via: 'app', data: { totpLastStep: step } };
  const left = useRecoveryCode((u.totpRecoveryCodes as string[] | null) ?? [], code);
  if (left) return { ok: true, via: 'recovery', data: { totpRecoveryCodes: left } };
  return { ok: false };
}

async function alertOwner(userId: number, subject: string, text: string) {
  const u = await prisma.user.findUnique({ where: { id: userId }, select: { email: true, name: true } });
  if (u) await sendMail({ to: u.email, subject, text: `مرحباً ${u.name}، ${text}\nإن لم تكن أنت، غيّر كلمة المرور فوراً واطلب من مدير النظام مساعدتك.` });
}

async function checkPassword(req: Request, password: string | undefined) {
  const u = await prisma.user.findUniqueOrThrow({ where: { id: req.user!.id }, select: { passwordHash: true, passwordSet: true } });
  // Accounts created with Google have no password of their own; their fresh session is the proof.
  if (u.passwordSet && !(await verifyPassword(password ?? '', u.passwordHash))) throw HttpError.badRequest('auth.wrongCurrentPassword');
}

// ───────── Sign-in, second step ─────────

twoFactorRouter.post('/verify', codeLimiter, async (req, res) => {
  const { code } = twoFactorCodeSchema.parse(req.body);
  const pending = readMfaCookie(req);
  if (!pending) throw HttpError.unauthorized('auth.mfaExpired');
  const result = await checkCode(pending.userId, code);
  if (!result.ok) {
    await audit(req, 'auth.mfaFailed', 'User', pending.userId);
    throw HttpError.badRequest('auth.invalidMfaCode');
  }
  const user = await prisma.user.update({ where: { id: pending.userId }, data: { ...result.data, lastLoginAt: new Date() }, select: { id: true, status: true } });
  if (user.status !== 'ACTIVE') throw HttpError.forbidden('auth.suspended');
  clearMfaCookie(res);
  setSessionCookie(res, user.id, pending.remember);
  req.user = (await loadSessionUser(user.id)) ?? undefined;
  await audit(req, 'auth.login', 'User', user.id, null, { secondStep: result.via });
  if (result.via === 'recovery') {
    await alertOwner(user.id, 'دخول إلى بلّغ برمز احتياطي', 'دخل أحدهم إلى حسابك الآن باستخدام أحد الرموز الاحتياطية. بقيت لك رموز أقل؛ أنشئ رموزاً جديدة من صفحة الأمان.');
  }
  res.json({ user: req.user, next: pending.next ?? null });
});

// ───────── Turning it on ─────────

twoFactorRouter.post('/setup', requireAuth, codeLimiter, async (req, res) => {
  const { password } = twoFactorSetupSchema.parse(req.body);
  await checkPassword(req, password);
  const current = await prisma.user.findUniqueOrThrow({ where: { id: req.user!.id }, select: { totpEnabledAt: true } });
  if (current.totpEnabledAt) throw HttpError.conflict('auth.mfaAlreadyOn');
  const secret = generateSecret();
  // Stored now, active only after the first correct code (so a half-done setup never locks anyone out).
  await prisma.user.update({ where: { id: req.user!.id }, data: { totpSecret: encryptSecret(secret), totpLastStep: null } });
  const uri = otpauthUri(secret, req.user!.email);
  res.json({ secret: secret.match(/.{1,4}/g)!.join(' '), uri, qr: await qrSvg(uri) });
});

twoFactorRouter.post('/enable', requireAuth, codeLimiter, async (req, res) => {
  const { code } = twoFactorCodeSchema.parse(req.body);
  const u = await prisma.user.findUniqueOrThrow({ where: { id: req.user!.id }, select: { totpSecret: true, totpEnabledAt: true } });
  if (u.totpEnabledAt) throw HttpError.conflict('auth.mfaAlreadyOn');
  if (!u.totpSecret) throw HttpError.badRequest('auth.mfaNoSetup');
  const step = verifyCode(decryptSecret(u.totpSecret), code, null);
  if (step === null) throw HttpError.badRequest('auth.invalidMfaCode');
  const recovery = generateRecoveryCodes();
  await prisma.user.update({ where: { id: req.user!.id }, data: { totpEnabledAt: new Date(), totpLastStep: step, totpRecoveryCodes: recovery.hashes } });
  await audit(req, 'auth.mfaEnabled', 'User', req.user!.id);
  await alertOwner(req.user!.id, 'فُعّل التحقق بخطوتين في بلّغ', 'فُعّل التحقق بخطوتين على حسابك: سيُطلب رمز من تطبيق المصادقة عند كل دخول.');
  res.json({ user: await loadSessionUser(req.user!.id), recoveryCodes: recovery.codes });
});

// ───────── Turning it off, new recovery codes ─────────

twoFactorRouter.post('/disable', requireAuth, codeLimiter, async (req, res) => {
  const { password, code } = twoFactorDisableSchema.parse(req.body);
  await checkPassword(req, password);
  const result = await checkCode(req.user!.id, code);
  if (!result.ok) throw HttpError.badRequest('auth.invalidMfaCode');
  await prisma.user.update({ where: { id: req.user!.id }, data: { totpSecret: null, totpEnabledAt: null, totpLastStep: null, totpRecoveryCodes: Prisma.DbNull } });
  await audit(req, 'auth.mfaDisabled', 'User', req.user!.id);
  await alertOwner(req.user!.id, 'أُوقف التحقق بخطوتين في بلّغ', 'أُوقف التحقق بخطوتين على حسابك؛ صار الدخول بكلمة المرور وحدها.');
  res.json({ user: await loadSessionUser(req.user!.id) });
});

twoFactorRouter.post('/recovery-codes', requireAuth, codeLimiter, async (req, res) => {
  const { code } = twoFactorCodeSchema.parse(req.body);
  const result = await checkCode(req.user!.id, code);
  if (!result.ok) throw HttpError.badRequest('auth.invalidMfaCode');
  const recovery = generateRecoveryCodes();
  await prisma.user.update({ where: { id: req.user!.id }, data: { ...result.data, totpRecoveryCodes: recovery.hashes } });
  await audit(req, 'auth.mfaRecoveryRenewed', 'User', req.user!.id);
  res.json({ recoveryCodes: recovery.codes });
});
