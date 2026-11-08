import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.ts';
import { prisma } from '../src/db.ts';
import { outbox } from '../src/lib/mailer.ts';
import { cookieOf, loginAs, photoWithGps } from './helpers.ts';

const app = createApp();
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe('reports are visible only to their reporter and the responsible team', () => {
  let mawasiReport = 0;
  let citizen = '';

  beforeAll(async () => {
    citizen = await loginAs(app, 'citizen@balligh.test');
    const res = await request(app).post('/api/v1/reports').set('Cookie', citizen)
      .field('description', 'تجمع مياه بين الخيام في المواصي').field('latitude', 31.35).field('longitude', 34.26)
      .attach('images', await photoWithGps(3), { filename: 'p.jpg', contentType: 'image/jpeg' });
    mawasiReport = res.body.report.id;
  });

  it("a reviewer from another organization cannot open it, even by guessing the id", async () => {
    const reviewer = await loginAs(app, 'reviewer@balligh.test'); // demo municipality; Mawasi belongs to the relief org
    expect((await request(app).get(`/api/v1/reports/${mawasiReport}`).set('Cookie', reviewer)).status).toBe(404);
    expect((await request(app).post(`/api/v1/reports/${mawasiReport}/reanalyze`).set('Cookie', reviewer)).status).toBe(404);
  });

  it('the reporter and system admins can', async () => {
    expect((await request(app).get(`/api/v1/reports/${mawasiReport}`).set('Cookie', citizen)).status).toBe(200);
    const admin = await loginAs(app, 'admin@balligh.test');
    expect((await request(app).get(`/api/v1/reports/${mawasiReport}`).set('Cookie', admin)).status).toBe(200);
  });
});

describe('a password change ends other sessions', () => {
  it('changing the password signs out the other devices but keeps this one', async () => {
    const phone = await loginAs(app, 'org@balligh.test');
    const laptop = await loginAs(app, 'org@balligh.test');
    await sleep(1100); // sessions are dated to the second
    const change = await request(app).post('/api/v1/auth/change-password').set('Cookie', laptop)
      .send({ currentPassword: 'Balligh@2026', newPassword: 'NewSecret123' });
    expect(change.status).toBe(200);
    const fresh = cookieOf(change);
    expect((await request(app).get('/api/v1/auth/me').set('Cookie', phone)).body.user).toBeNull();
    expect((await request(app).get('/api/v1/auth/me').set('Cookie', fresh)).body.user.email).toBe('org@balligh.test');
  });

  it('resetting a forgotten password signs out everyone', async () => {
    const stolen = await loginAs(app, 'citizen@balligh.test');
    await sleep(1100);
    await request(app).post('/api/v1/auth/forgot-password').send({ email: 'citizen@balligh.test' });
    const token = new URL(outbox.findLast((m) => m.link?.includes('reset-password'))!.link!).searchParams.get('token');
    expect((await request(app).post('/api/v1/auth/reset-password').send({ token, password: 'Recovered123' })).status).toBe(200);
    expect((await request(app).get('/api/v1/auth/me').set('Cookie', stolen)).body.user).toBeNull();
    expect(await prisma.auditLog.count({ where: { action: 'auth.passwordReset' } })).toBe(1);
  });
});

describe('writes must come from our own site', () => {
  it('refuses a state-changing request sent from another website', async () => {
    const res = await request(app).post('/api/v1/public/contact').set('Origin', 'https://evil.example')
      .send({ name: 'x', email: 'x@example.org', subject: 'xyz', body: 'رسالة من موقع آخر' });
    expect(res.status).toBe(403);
  });

  it('accepts our web origin and same-host requests, and never blocks reads', async () => {
    const body = { name: 'زائر', email: 'v@example.org', subject: 'سؤال', body: 'رسالة من الموقع نفسه.' };
    expect((await request(app).post('/api/v1/public/contact').set('Origin', 'http://localhost:5173').send(body)).status).toBe(201);
    expect((await request(app).get('/api/v1/public/categories').set('Origin', 'https://evil.example')).status).toBe(200);
  });
});

describe('logging out really ends the session', () => {
  it('a copy of the cookie stops working once its owner logs out', async () => {
    const cookie = await loginAs(app, 'reviewer@balligh.test');
    const stolen = cookie; // e.g. copied from a shared computer
    expect((await request(app).get('/api/v1/auth/me').set('Cookie', cookie)).body.user).not.toBeNull();
    const out = await request(app).post('/api/v1/auth/logout').set('Cookie', cookie);
    expect(out.status).toBe(204);
    expect(out.headers['set-cookie']?.[0]).toMatch(/balligh_session=;/);
    expect((await request(app).get('/api/v1/auth/me').set('Cookie', stolen)).body.user).toBeNull();
    expect((await request(app).get('/api/v1/reports/mine').set('Cookie', stolen)).status).toBe(401);
  });

  it('logging out on one device leaves the others signed in', async () => {
    const phone = await loginAs(app, 'reviewer@balligh.test');
    const laptop = await loginAs(app, 'reviewer@balligh.test');
    await request(app).post('/api/v1/auth/logout').set('Cookie', phone);
    expect((await request(app).get('/api/v1/auth/me').set('Cookie', laptop)).body.user).not.toBeNull();
  });

  it('"sign out of all devices" ends every session', async () => {
    const phone = await loginAs(app, 'admin@balligh.test');
    const laptop = await loginAs(app, 'admin@balligh.test');
    await sleep(1100); // sessions are dated to the second
    expect((await request(app).post('/api/v1/auth/logout-all').set('Cookie', laptop)).status).toBe(204);
    expect((await request(app).get('/api/v1/auth/me').set('Cookie', phone)).body.user).toBeNull();
    expect((await request(app).get('/api/v1/auth/me').set('Cookie', laptop)).body.user).toBeNull();
    // Signing in again works.
    const again = await loginAs(app, 'admin@balligh.test');
    expect((await request(app).get('/api/v1/auth/me').set('Cookie', again)).body.user).not.toBeNull();
  });
});
