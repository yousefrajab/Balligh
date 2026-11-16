/**
 * Short sessions: login is asked again after 30 minutes without activity; while the user is active the
 * session renews itself, and the replaced token stops working after a minute of grace.
 */
import { randomUUID } from 'node:crypto';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app.ts';
import { config } from '../src/config.ts';
import { prisma } from '../src/db.ts';
import { SESSION_IDLE_MINUTES } from '../src/lib/auth.ts';
import { cookieOf, loginAs } from './helpers.ts';

const app = createApp();
const now = () => Math.floor(Date.now() / 1000);

/** A session cookie as the server would have issued it `minutesAgo` minutes ago. */
async function oldSession(email: string, minutesAgo: number) {
  const user = await prisma.user.findUniqueOrThrow({ where: { email } });
  const iat = now() - minutesAgo * 60;
  const token = jwt.sign({ sub: String(user.id), rem: false, iat, exp: iat + SESSION_IDLE_MINUTES * 60, jti: randomUUID() }, config.JWT_SECRET);
  return `balligh_session=${token}`;
}

describe('short sessions', () => {
  it('a new login is a browser-session cookie that expires on the server after 30 minutes', async () => {
    const res = await request(app).post('/api/v1/auth/login').send({ email: 'citizen@balligh.test', password: 'Balligh@2026' });
    const header = (res.headers['set-cookie'] as unknown as string[]).find((c) => c.startsWith('balligh_session='))!;
    expect(header).not.toMatch(/Max-Age|Expires/i); // gone when the browser closes
    const payload = jwt.decode(cookieOf(res).split('=')[1]) as { iat: number; exp: number };
    expect(payload.exp - payload.iat).toBe(SESSION_IDLE_MINUTES * 60);
  });

  it('after 30 minutes without activity, login is required again', async () => {
    const expired = await oldSession('citizen@balligh.test', SESSION_IDLE_MINUTES + 1);
    expect((await request(app).get('/api/v1/auth/me').set('Cookie', expired)).body.user).toBeNull();
    expect((await request(app).get('/api/v1/reports/mine').set('Cookie', expired)).status).toBe(401);
  });

  it('an active user is renewed; the replaced token keeps one minute of grace', async () => {
    const tenMinutesOld = await oldSession('citizen@balligh.test', 10);
    const res = await request(app).get('/api/v1/auth/me').set('Cookie', tenMinutesOld);
    expect(res.body.user?.email).toBe('citizen@balligh.test');
    const renewed = cookieOf(res);
    expect(renewed).toMatch(/^balligh_session=/);
    expect((jwt.decode(renewed.split('=')[1]) as { iat: number }).iat).toBeGreaterThanOrEqual(now() - 2);

    // Requests the page sent in parallel with the old token still succeed (grace minute)…
    expect((await request(app).get('/api/v1/auth/me').set('Cookie', tenMinutesOld)).body.user).not.toBeNull();
    // …and the renewed one works.
    expect((await request(app).get('/api/v1/auth/me').set('Cookie', renewed)).body.user).not.toBeNull();

    // Once the grace minute has passed (simulated), the old token is dead.
    const jti = (jwt.decode(tenMinutesOld.split('=')[1]) as { jti: string }).jti;
    await prisma.revokedSession.update({ where: { jti }, data: { createdAt: new Date(Date.now() - 1000) } });
    expect((await request(app).get('/api/v1/auth/me').set('Cookie', tenMinutesOld)).body.user).toBeNull();
  });

  it('a fresh session is not renewed on every request', async () => {
    const cookie = await loginAs(app, 'citizen@balligh.test');
    const res = await request(app).get('/api/v1/auth/me').set('Cookie', cookie);
    expect(cookieOf(res)).toBe('');
  });

  it('logging out during the grace minute still ends the old token at once', async () => {
    const old = await oldSession('reviewer@balligh.test', 10);
    await request(app).get('/api/v1/auth/me').set('Cookie', old); // renewal: old token now in its grace minute
    await request(app).post('/api/v1/auth/logout').set('Cookie', old);
    expect((await request(app).get('/api/v1/auth/me').set('Cookie', old)).body.user).toBeNull();
  });
});
