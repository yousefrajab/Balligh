/**
 * "Continue with Google" (the code-for-token swap is replaced: no network in tests) and the safe email change.
 */
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.ts';
import { config } from '../src/config.ts';
import { prisma } from '../src/db.ts';
import { outbox } from '../src/lib/mailer.ts';
import { google, type GoogleProfile } from '../src/routes/google.ts';
import { DEV_PASSWORD } from '../prisma/seed.ts';
import { cookieOf, loginAs } from './helpers.ts';

const app = createApp();
const original = { id: config.GOOGLE_CLIENT_ID, secret: config.GOOGLE_CLIENT_SECRET, exchange: google.exchange };
let nextProfile: GoogleProfile;

beforeAll(() => {
  config.GOOGLE_CLIENT_ID = 'test-client.apps.googleusercontent.com';
  config.GOOGLE_CLIENT_SECRET = 'test-secret';
  google.exchange = async () => nextProfile;
});
afterAll(() => {
  config.GOOGLE_CLIENT_ID = original.id;
  config.GOOGLE_CLIENT_SECRET = original.secret;
  google.exchange = original.exchange;
});

const flowCookie = (res: request.Response) =>
  ((res.headers['set-cookie'] as unknown as string[]) ?? []).find((c) => c.startsWith('balligh_oauth='))!.split(';')[0];

/** Start → Google (skipped) → callback, as the browser would. */
async function googleSignIn(profile: GoogleProfile, opts: { cookie?: string; mode?: 'link'; tamper?: boolean } = {}) {
  nextProfile = profile;
  const start = await request(app).get(`/api/v1/auth/google/start?next=/app/reports${opts.mode ? '&mode=link' : ''}`).set('Cookie', opts.cookie ?? '');
  expect(start.status).toBe(302);
  const to = new URL(start.headers.location);
  expect(to.host).toBe('accounts.google.com');
  expect(to.searchParams.get('code_challenge_method')).toBe('S256');
  const state = opts.tamper ? 'forged' : to.searchParams.get('state')!;
  return request(app).get(`/api/v1/auth/google/callback?code=abc&state=${state}`).set('Cookie', [flowCookie(start), opts.cookie ?? ''].filter(Boolean).join('; '));
}

describe('Continue with Google', () => {
  it('the site knows whether the button should show', async () => {
    expect((await request(app).get('/api/v1/auth/google/providers')).body).toEqual({ google: true });
  });

  it('creates a verified account without a password and signs in', async () => {
    const res = await googleSignIn({ sub: 'g-100', email: 'new.person@gmail.com', emailVerified: true, name: 'شخص جديد' });
    expect(res.status).toBe(302);
    expect(res.headers.location).toBe('/app?welcome=1');
    const me = await request(app).get('/api/v1/auth/me').set('Cookie', cookieOf(res));
    expect(me.body.user).toMatchObject({ email: 'new.person@gmail.com', emailVerified: true, hasPassword: false, googleLinked: true });

    // Next time: the same Google account signs in to the same Balligh account, back to where it was going.
    const again = await googleSignIn({ sub: 'g-100', email: 'new.person@gmail.com', emailVerified: true, name: 'x' });
    expect(again.headers.location).toBe('/app/reports');
    expect(await prisma.user.count({ where: { email: 'new.person@gmail.com' } })).toBe(1);
  });

  it('a forged state or an unverified Google email is refused', async () => {
    expect((await googleSignIn({ sub: 'g-1', email: 'a@gmail.com', emailVerified: true, name: 'a' }, { tamper: true })).headers.location).toBe('/login?oauth=failed');
    expect((await googleSignIn({ sub: 'g-2', email: 'b@gmail.com', emailVerified: false, name: 'b' })).headers.location).toBe('/login?oauth=unverified');
    expect((await request(app).get('/api/v1/auth/google/callback?code=x&state=y')).headers.location).toBe('/login?oauth=expired');
  });

  it('an unverified account with the same email loses the squatter\'s password (pre-account takeover)', async () => {
    const reg = await request(app).post('/api/v1/auth/register').send({ name: 'منتحل', email: 'victim@gmail.com', password: 'Squatter123', phone: '' });
    const squatter = cookieOf(reg);
    const res = await googleSignIn({ sub: 'g-200', email: 'victim@gmail.com', emailVerified: true, name: 'الضحية' });
    expect(res.status).toBe(302);
    // The squatter's session and password no longer work; the real owner is in.
    expect((await request(app).get('/api/v1/auth/me').set('Cookie', squatter)).body.user).toBeNull();
    expect((await request(app).post('/api/v1/auth/login').send({ email: 'victim@gmail.com', password: 'Squatter123' })).status).toBe(401);
    expect((await request(app).get('/api/v1/auth/me').set('Cookie', cookieOf(res))).body.user.email).toBe('victim@gmail.com');
  });

  it('links from the profile; unlinking needs a password first', async () => {
    const citizen = await loginAs(app, 'citizen@balligh.test');
    const linked = await googleSignIn({ sub: 'g-300', email: 'citizen.personal@gmail.com', emailVerified: true, name: 'م' }, { cookie: citizen, mode: 'link' });
    expect(linked.headers.location).toBe('/app/profile?google=linked');
    // Another account cannot take the same Google account.
    const reviewer = await loginAs(app, 'reviewer@balligh.test');
    expect((await googleSignIn({ sub: 'g-300', email: 'x@gmail.com', emailVerified: true, name: 'x' }, { cookie: reviewer, mode: 'link' })).headers.location).toBe('/app/profile?google=taken');
    // The citizen has a password: unlinking is allowed.
    expect((await request(app).delete('/api/v1/auth/google').set('Cookie', citizen)).body.user.googleLinked).toBe(false);

    // A Google-only account must set a password before unlinking.
    const g = await googleSignIn({ sub: 'g-400', email: 'only.google@gmail.com', emailVerified: true, name: 'غ' });
    const cookie = cookieOf(g);
    expect((await request(app).delete('/api/v1/auth/google').set('Cookie', cookie)).body.error).toBe('auth.setPasswordFirst');
    const set = await request(app).post('/api/v1/auth/set-password').set('Cookie', cookie).send({ newPassword: 'MyOwnPass1' });
    expect(set.body.user.hasPassword).toBe(true);
    expect((await request(app).post('/api/v1/auth/set-password').set('Cookie', cookie).send({ newPassword: 'Another123' })).status).toBe(409);
    expect((await request(app).post('/api/v1/auth/login').send({ email: 'only.google@gmail.com', password: 'MyOwnPass1' })).status).toBe(200);
  });
});

describe('changing the account email', () => {
  it('needs the password, waits for the new inbox, warns the old one, then ends every session', async () => {
    const reg = await request(app).post('/api/v1/auth/register').send({ name: 'مغيّر', email: 'old.box@balligh.test', password: 'Changer123', phone: '' });
    const cookie = cookieOf(reg);
    expect((await request(app).post('/api/v1/auth/email/change').set('Cookie', cookie).send({ newEmail: 'new.box@balligh.test', password: 'wrong' })).body.error).toBe('auth.wrongCurrentPassword');
    expect((await request(app).post('/api/v1/auth/email/change').set('Cookie', cookie).send({ newEmail: 'citizen@balligh.test', password: 'Changer123' })).status).toBe(409);

    const asked = await request(app).post('/api/v1/auth/email/change').set('Cookie', cookie).send({ newEmail: 'New.Box@balligh.test', password: 'Changer123' });
    expect(asked.body.user).toMatchObject({ email: 'old.box@balligh.test', pendingEmail: 'new.box@balligh.test' });
    const toNew = outbox.findLast((m) => m.to === 'new.box@balligh.test')!;
    expect(outbox.findLast((m) => m.to === 'old.box@balligh.test')?.text).toContain('new.box@balligh.test');
    // Nothing changed yet: the old email still signs in.
    expect((await request(app).post('/api/v1/auth/login').send({ email: 'old.box@balligh.test', password: 'Changer123' })).status).toBe(200);

    const token = new URL(toNew.link!).searchParams.get('token');
    const done = await request(app).post('/api/v1/auth/email/confirm').send({ token });
    expect(done.body).toMatchObject({ ok: true, email: 'new.box@balligh.test' });
    expect((await request(app).post('/api/v1/auth/email/confirm').send({ token })).status).toBe(400); // once only
    expect((await request(app).get('/api/v1/auth/me').set('Cookie', cookie)).body.user).toBeNull();
    expect((await request(app).post('/api/v1/auth/login').send({ email: 'old.box@balligh.test', password: 'Changer123' })).status).toBe(401);
    const fresh = await request(app).post('/api/v1/auth/login').send({ email: 'new.box@balligh.test', password: 'Changer123' });
    expect(fresh.body.user).toMatchObject({ email: 'new.box@balligh.test', emailVerified: true, pendingEmail: null });
  });

  it('seed accounts still sign in with their password', async () => {
    expect((await request(app).post('/api/v1/auth/login').send({ email: 'org@balligh.test', password: DEV_PASSWORD })).status).toBe(200);
  });
});
