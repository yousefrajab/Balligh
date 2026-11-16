/**
 * Text messages (SMS) through Twilio's REST API — no SDK, one HTTPS call.
 *
 * SMS costs money, so: it goes only to a number its owner verified with a code, only for important
 * news (resolved, verified, started, rejected, urgent alerts for the team), and never beyond
 * SMS_DAILY_LIMIT messages a day. Without Twilio settings (development) messages are only logged, and
 * the verification code is shown on screen so the whole flow can still be tried.
 */
import { randomInt } from 'node:crypto';
import { config, isProduction } from '../config.ts';
import { prisma } from '../db.ts';
import { sha256 } from '../lib/auth.ts';
import { HttpError } from '../lib/errors.ts';
import type { DeliveryResult } from '../lib/mailer.ts';

export const smsEnabled = () => Boolean(config.TWILIO_ACCOUNT_SID && config.TWILIO_AUTH_TOKEN && config.TWILIO_FROM);
export const smsOutbox: { to: string; text: string }[] = [];

const CODE_MINUTES = 10;
const MAX_CODES_PER_DAY = 5;
const MAX_ATTEMPTS = 5;
const attempts = new Map<number, number>();

async function sentToday() {
  const start = new Date(); start.setHours(0, 0, 0, 0);
  return prisma.notificationDelivery.count({ where: { channel: 'sms', status: 'SENT', createdAt: { gte: start } } });
}

export async function sendSms(to: string, text: string): Promise<DeliveryResult> {
  if (config.NODE_ENV === 'test' || !smsEnabled()) {
    smsOutbox.push({ to, text });
    if (smsOutbox.length > 50) smsOutbox.shift();
    if (config.NODE_ENV !== 'test') console.log(`\n[sms] to=${to}\n${text}\n`);
    return { status: 'LOGGED' };
  }
  if ((await sentToday()) >= config.SMS_DAILY_LIMIT) return { status: 'FAILED', error: 'daily SMS limit reached' };
  try {
    const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${config.TWILIO_ACCOUNT_SID}/Messages.json`, {
      method: 'POST',
      headers: {
        authorization: `Basic ${Buffer.from(`${config.TWILIO_ACCOUNT_SID}:${config.TWILIO_AUTH_TOKEN}`).toString('base64')}`,
        'content-type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams({ To: to, From: config.TWILIO_FROM, Body: text }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as { message?: string };
      return { status: 'FAILED', error: (body.message ?? `Twilio ${res.status}`).slice(0, 250) };
    }
    return { status: 'SENT' };
  } catch (err) {
    return { status: 'FAILED', error: (err as Error).message.slice(0, 250) };
  }
}

const codeHash = (userId: number, phone: string, code: string) => sha256(`${userId}:${phone}:${code}`);

/** Saves the number (unverified) and texts it a 6-digit code. */
export async function startPhoneVerification(userId: number, phone: string) {
  const recent = await prisma.userToken.findMany({
    where: { userId, type: 'PHONE_VERIFY', createdAt: { gte: new Date(Date.now() - 86_400_000) } }, orderBy: { createdAt: 'desc' }, select: { createdAt: true },
  });
  if (recent[0] && Date.now() - recent[0].createdAt.getTime() < 60_000) throw new HttpError(429, 'errors.phoneCodeWait');
  if (recent.length >= MAX_CODES_PER_DAY) throw new HttpError(429, 'errors.phoneCodeLimit');

  const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
  await prisma.$transaction([
    prisma.user.update({ where: { id: userId }, data: { phone, phoneVerifiedAt: null } }),
    prisma.userToken.updateMany({ where: { userId, type: 'PHONE_VERIFY', usedAt: null }, data: { usedAt: new Date() } }),
    prisma.userToken.create({ data: { userId, type: 'PHONE_VERIFY', tokenHash: codeHash(userId, phone, code), expiresAt: new Date(Date.now() + CODE_MINUTES * 60_000) } }),
  ]);
  attempts.delete(userId);
  const result = await sendSms(phone, `رمز التحقق في بلّغ: ${code}\nصالح ${CODE_MINUTES} دقائق. لا تشاركه مع أحد.`);
  await prisma.notificationDelivery.create({ data: { userId, type: 'phone.verify', channel: 'sms', status: result.status, error: result.error } });
  if (result.status === 'FAILED') throw new HttpError(502, 'errors.smsFailed');
  // Without an SMS provider (development) the code is shown on screen, so the flow can be tried end to end.
  return { sent: result.status === 'SENT', devCode: !isProduction && !smsEnabled() ? code : undefined, expiresInMinutes: CODE_MINUTES };
}

export async function confirmPhone(userId: number, code: string) {
  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { phone: true } });
  const tries = (attempts.get(userId) ?? 0) + 1;
  attempts.set(userId, tries);
  if (!user.phone || tries > MAX_ATTEMPTS) throw new HttpError(429, 'errors.phoneCodeLimit');
  const token = await prisma.userToken.findUnique({ where: { tokenHash: codeHash(userId, user.phone, code.trim()) } });
  if (!token || token.userId !== userId || token.type !== 'PHONE_VERIFY' || token.usedAt || token.expiresAt < new Date()) {
    throw new HttpError(422, 'errors.phoneCodeWrong');
  }
  attempts.delete(userId);
  await prisma.$transaction([
    prisma.userToken.update({ where: { id: token.id }, data: { usedAt: new Date() } }),
    prisma.user.update({ where: { id: userId }, data: { phoneVerifiedAt: new Date() } }),
  ]);
}
