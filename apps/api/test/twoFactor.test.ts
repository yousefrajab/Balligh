/**
 * Two-step sign-in: the algorithm against the RFC's own test values, then the whole flow — setup, sign-in
 * with the code, replay refused, recovery codes once only, Google too, the admin reset, and staff powers
 * withheld until it is on when the server requires it.
 */
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.ts';
import { config } from '../src/config.ts';
import { prisma } from '../src/db.ts';
import { outbox } from '../src/lib/mailer.ts';
import {
  base32Encode, codeAt, currentStep, decryptSecret, encryptSecret, generateRecoveryCodes, useRecoveryCode, verifyCode,
} from '../src/lib/totp.ts';
import { DEV_PASSWORD } from '../prisma/seed.ts';
import { cookieOf, loginAs } from './helpers.ts';

const app = createApp();
const cookies = (res: request.Response) => (res.headers['set-cookie'] as unknown as string[] | undefined) ?? [];
const mfaCookie = (res: request.Response) => cookies(res).find((c) => c.startsWith('balligh_mfa='))?.split(';')[0] ?? '';

/** The secret a user's app would hold (read back the way the server stores it). */
async function secretOf(email: string) {
  const u = await prisma.user.findUniqueOrThrow({ where: { email }, select: { totpSecret: true } });
  return decryptSecret(u.totpSecret!);
}

/** Turns two-step sign-in on for an account; returns its recovery codes. */
async function enable(email: string) {
  const session = await loginAs(app, email);
  const setup = await request(app).post('/api/v1/auth/2fa/setup').set('Cookie', session).send({ password: DEV_PASSWORD });
  expect(setup.status).toBe(200);
  const on = await request(app).post('/api/v1/auth/2fa/enable').set('Cookie', session)
    .send({ code: codeAt(await secretOf(email), currentStep()) });
  expect(on.status).toBe(200);
  return on.body.recoveryCodes as string[];
}

describe('the algorithm (RFC 6238)', () => {
  // RFC 6238 appendix B, SHA-1, secret "12345678901234567890": the last 6 digits of the published codes.
  const secret = base32Encode(Buffer.from('12345678901234567890'));
  it.each([[59, '287082'], [1111111109, '081804'], [1111111111, '050471'], [1234567890, '005924'], [2000000000, '279037']])(
    'at %i s the code is %s', (seconds, code) => {
      expect(codeAt(secret, Math.floor(seconds / 30))).toBe(code);
    });

  it('accepts one step of clock drift, not two, and never the same step twice', () => {
    const now = 1_700_000_000_000;
    const step = currentStep(now);
    expect(verifyCode(secret, codeAt(secret, step - 1), null, now)).toBe(step - 1);
    expect(verifyCode(secret, codeAt(secret, step - 2), null, now)).toBeNull();
    expect(verifyCode(secret, codeAt(secret, step), step, now)).toBeNull();
    expect(verifyCode(secret, 'abcdef', null, now)).toBeNull();
  });

  it('the stored secret is encrypted, and tampering is detected', () => {
    const stored = encryptSecret(secret);
    expect(stored).not.toContain(secret);
    expect(decryptSecret(stored)).toBe(secret);
    const parts = stored.split(':');
    parts[3] = Buffer.from('tampered').toString('base64url');
    expect(() => decryptSecret(parts.join(':'))).toThrow();
  });

  it('recovery codes are kept as hashes and each works once', () => {
    const { codes, hashes } = generateRecoveryCodes();
    expect(codes).toHaveLength(10);
    expect(hashes.join()).not.toContain(codes[0].replace('-', ''));
    const left = useRecoveryCode(hashes, codes[0].toLowerCase());
    expect(left).toHaveLength(9);
    expect(useRecoveryCode(left!, codes[0])).toBeNull();
  });
});

describe('signing in with the second step', () => {
  let recovery: string[];
  beforeAll(async () => { recovery = await enable('citizen@balligh.test'); });

  it('the password alone gives no session, only the chance to enter a code', async () => {
    const res = await request(app).post('/api/v1/auth/login').send({ email: 'citizen@balligh.test', password: DEV_PASSWORD });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ mfaRequired: true });
    expect(cookieOf(res)).toBe('');
    // The pending note is not a session: used as one, it is just a guest.
    const asSession = mfaCookie(res).replace('balligh_mfa=', 'balligh_session=');
    expect((await request(app).get('/api/v1/auth/me').set('Cookie', asSession)).body.user).toBeNull();
  });

  it('the right code completes the sign-in; the same code cannot be used again', async () => {
    const first = await request(app).post('/api/v1/auth/login').send({ email: 'citizen@balligh.test', password: DEV_PASSWORD });
    // A fresh step (the one enable() used is spent).
    const code = codeAt(await secretOf('citizen@balligh.test'), currentStep() + 1);
    const ok = await request(app).post('/api/v1/auth/2fa/verify').set('Cookie', mfaCookie(first)).send({ code });
    expect(ok.status).toBe(200);
    expect(ok.body.user.twoFactor).toBe(true);
    expect(cookieOf(ok)).not.toBe('');

    const again = await request(app).post('/api/v1/auth/login').send({ email: 'citizen@balligh.test', password: DEV_PASSWORD });
    const replay = await request(app).post('/api/v1/auth/2fa/verify').set('Cookie', mfaCookie(again)).send({ code });
    expect(replay.status).toBe(400);
    expect(replay.body.error).toBe('auth.invalidMfaCode');
  });

  it('a wrong code, or no pending sign-in, gets nothing', async () => {
    const first = await request(app).post('/api/v1/auth/login').send({ email: 'citizen@balligh.test', password: DEV_PASSWORD });
    expect((await request(app).post('/api/v1/auth/2fa/verify').set('Cookie', mfaCookie(first)).send({ code: '000000' })).status).toBe(400);
    const none = await request(app).post('/api/v1/auth/2fa/verify').send({ code: '123456' });
    expect(none.status).toBe(401);
    expect(none.body.error).toBe('auth.mfaExpired');
  });

  it('a recovery code works once, and the owner is told by email', async () => {
    const first = await request(app).post('/api/v1/auth/login').send({ email: 'citizen@balligh.test', password: DEV_PASSWORD });
    const ok = await request(app).post('/api/v1/auth/2fa/verify').set('Cookie', mfaCookie(first)).send({ code: recovery[0] });
    expect(ok.status).toBe(200);
    expect(outbox.at(-1)?.subject).toContain('رمز احتياطي');
    const second = await request(app).post('/api/v1/auth/login').send({ email: 'citizen@balligh.test', password: DEV_PASSWORD });
    expect((await request(app).post('/api/v1/auth/2fa/verify').set('Cookie', mfaCookie(second)).send({ code: recovery[0] })).status).toBe(400);
  });

  it('five wrong codes in a row are stopped', async () => {
    const first = await request(app).post('/api/v1/auth/login').send({ email: 'citizen@balligh.test', password: DEV_PASSWORD });
    const statuses: number[] = [];
    for (let i = 0; i < 6; i++) {
      const r = await request(app).post('/api/v1/auth/2fa/verify').set('Cookie', mfaCookie(first)).set('x-test-rate-limit', '1').send({ code: '111111' });
      statuses.push(r.status);
    }
    expect(statuses.slice(0, 5).every((s) => s === 400)).toBe(true);
    expect(statuses[5]).toBe(429);
  });

  it('turning it off needs the password and a code, and is reported by email', async () => {
    const first = await request(app).post('/api/v1/auth/login').send({ email: 'citizen@balligh.test', password: DEV_PASSWORD });
    const ok = await request(app).post('/api/v1/auth/2fa/verify').set('Cookie', mfaCookie(first)).send({ code: recovery[1] });
    const session = cookieOf(ok);
    const wrong = await request(app).post('/api/v1/auth/2fa/disable').set('Cookie', session).send({ password: 'not-it', code: recovery[2] });
    expect(wrong.body.error).toBe('auth.wrongCurrentPassword');
    const off = await request(app).post('/api/v1/auth/2fa/disable').set('Cookie', session).send({ password: DEV_PASSWORD, code: recovery[2] });
    expect(off.status).toBe(200);
    expect(off.body.user.twoFactor).toBe(false);
    expect(outbox.at(-1)?.subject).toContain('أُوقف');
    const plain = await request(app).post('/api/v1/auth/login').send({ email: 'citizen@balligh.test', password: DEV_PASSWORD });
    expect(plain.body.user).toBeTruthy();
  });
});

describe('Google sign-in still asks for the code', () => {
  it('an account with an authenticator is sent to the code step, not signed in', async () => {
    await enable('reviewer@balligh.test');
    const { google } = await import('../src/routes/google.ts');
    const saved = { id: config.GOOGLE_CLIENT_ID, secret: config.GOOGLE_CLIENT_SECRET, exchange: google.exchange };
    config.GOOGLE_CLIENT_ID = 'test-client.apps.googleusercontent.com';
    config.GOOGLE_CLIENT_SECRET = 'test-secret';
    google.exchange = async () => ({ sub: 'g-reviewer', email: 'reviewer@balligh.test', name: 'المراجع', emailVerified: true });
    try {
      const start = await request(app).get('/api/v1/auth/google/start');
      const flow = cookies(start).find((c) => c.startsWith('balligh_oauth='))!.split(';')[0];
      const state = new URL(start.headers.location).searchParams.get('state');
      const back = await request(app).get(`/api/v1/auth/google/callback?code=x&state=${state}`).set('Cookie', flow);
      expect(back.status).toBe(302);
      expect(back.headers.location).toBe('/login?mfa=1');
      expect(cookieOf(back)).toBe('');
      expect(mfaCookie(back)).not.toBe('');
    } finally {
      Object.assign(config, { GOOGLE_CLIENT_ID: saved.id, GOOGLE_CLIENT_SECRET: saved.secret });
      google.exchange = saved.exchange;
    }
  });
});

describe('the admin reset (lost phone)', () => {
  it('turns it off for that user, is audited, and tells them', async () => {
    await enable('org@balligh.test');
    const admin = await loginAs(app, 'admin@balligh.test');
    const org = await prisma.user.findUniqueOrThrow({ where: { email: 'org@balligh.test' } });
    const res = await request(app).post(`/api/v1/admin/users/${org.id}/reset-2fa`).set('Cookie', admin);
    expect(res.status).toBe(200);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: org.id } })).totpEnabledAt).toBeNull();
    expect(await prisma.auditLog.count({ where: { action: 'user.mfaReset', entityId: org.id } })).toBe(1);
    expect(outbox.at(-1)?.to).toBe('org@balligh.test');
  });
});

describe('staff powers need the second step when the server requires it', () => {
  beforeAll(() => { config.STAFF_2FA = 'required'; });
  afterAll(() => { config.STAFF_2FA = 'optional'; });

  it('an admin without it signs in as a plain user and is asked to set it up', async () => {
    await prisma.user.update({ where: { email: 'admin@balligh.test' }, data: { totpSecret: null, totpEnabledAt: null } });
    const session = await loginAs(app, 'admin@balligh.test');
    const me = (await request(app).get('/api/v1/auth/me').set('Cookie', session)).body.user;
    expect(me.role).toBe('USER');
    expect(me.twoFactorSetupRequired).toBe(true);
    expect((await request(app).get('/api/v1/admin/stats').set('Cookie', session)).status).toBe(403);
  });

  it('once it is on, the admin powers come back', async () => {
    await enable('admin@balligh.test');
    const first = await request(app).post('/api/v1/auth/login').send({ email: 'admin@balligh.test', password: DEV_PASSWORD });
    const code = codeAt(await secretOf('admin@balligh.test'), currentStep() + 1);
    const ok = await request(app).post('/api/v1/auth/2fa/verify').set('Cookie', mfaCookie(first)).send({ code });
    expect(ok.body.user.role).toBe('ADMIN');
    expect((await request(app).get('/api/v1/admin/stats').set('Cookie', cookieOf(ok))).status).toBe(200);
  });

  it('a citizen is never asked for it', async () => {
    const session = await loginAs(app, 'citizen@balligh.test');
    expect((await request(app).get('/api/v1/auth/me').set('Cookie', session)).body.user.twoFactorSetupRequired).toBe(false);
  });
});
