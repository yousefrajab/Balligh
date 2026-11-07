import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app.ts';
import { outbox } from '../src/lib/mailer.ts';
import { DEV_PASSWORD } from '../prisma/seed.ts';

const app = createApp();

function cookieOf(res: request.Response) {
  const raw = res.headers['set-cookie'] as unknown as string[] | undefined;
  return raw?.find((c) => c.startsWith('balligh_session='))?.split(';')[0] ?? '';
}

describe('accounts', () => {
  it('health reports the database', async () => {
    const res = await request(app).get('/api/v1/health');
    expect(res.status).toBe(200);
    expect(res.body.database).toBe('ok');
  });

  it('registers, signs in automatically and sends a verification link', async () => {
    const res = await request(app).post('/api/v1/auth/register').send({
      name: 'سارة', email: 'Sara@Example.com', password: 'secret123',
    });
    expect(res.status).toBe(201);
    expect(res.body.user).toMatchObject({ name: 'سارة', email: 'sara@example.com', role: 'USER', emailVerified: false });
    expect(cookieOf(res)).not.toBe('');
    expect(outbox.at(-1)?.link).toContain('/verify-email?token=');
  });

  it('rejects a duplicate email and weak passwords', async () => {
    const dup = await request(app).post('/api/v1/auth/register').send({ name: 'x y', email: 'sara@example.com', password: 'secret123' });
    expect(dup.status).toBe(409);
    expect(dup.body.error).toBe('auth.emailTaken');

    const weak = await request(app).post('/api/v1/auth/register').send({ name: 'x y', email: 'new@example.com', password: 'short' });
    expect(weak.status).toBe(422);
    expect(weak.body.fields.password).toBe('validation.passwordMin');
  });

  it('verifies the email with the emailed token, once', async () => {
    const token = new URL(outbox.findLast((m) => m.link?.includes('verify-email'))!.link!).searchParams.get('token');
    expect((await request(app).post('/api/v1/auth/verify-email').send({ token })).status).toBe(200);
    expect((await request(app).post('/api/v1/auth/verify-email').send({ token })).body.error).toBe('auth.invalidToken');
  });

  it('logs in, returns the session user with org memberships, and logs out', async () => {
    const bad = await request(app).post('/api/v1/auth/login').send({ email: 'reviewer@balligh.test', password: 'wrong' });
    expect(bad.status).toBe(401);
    expect(bad.body.error).toBe('auth.invalidCredentials');

    const res = await request(app).post('/api/v1/auth/login').send({ email: 'reviewer@balligh.test', password: DEV_PASSWORD });
    expect(res.status).toBe(200);
    const cookie = cookieOf(res);

    const me = await request(app).get('/api/v1/auth/me').set('Cookie', cookie);
    expect(me.body.user.memberships).toEqual([
      expect.objectContaining({ organizationName: 'بلدية تجريبية', role: 'REVIEWER' }),
    ]);

    const out = await request(app).post('/api/v1/auth/logout').set('Cookie', cookie);
    expect(out.status).toBe(204);
    expect(String(out.headers['set-cookie'])).toContain('balligh_session=;');
  });

  it('resets a forgotten password without revealing whether the email exists', async () => {
    const unknown = await request(app).post('/api/v1/auth/forgot-password').send({ email: 'nobody@example.com' });
    const known = await request(app).post('/api/v1/auth/forgot-password').send({ email: 'citizen@balligh.test' });
    expect(unknown.body).toEqual(known.body);

    const token = new URL(outbox.at(-1)!.link!).searchParams.get('token');
    const reset = await request(app).post('/api/v1/auth/reset-password').send({ token, password: 'newPass123' });
    expect(reset.status).toBe(200);

    const login = await request(app).post('/api/v1/auth/login').send({ email: 'citizen@balligh.test', password: 'newPass123' });
    expect(login.status).toBe(200);
  });

  it('blocks guests from protected actions', async () => {
    const res = await request(app).patch('/api/v1/auth/profile').send({ name: 'x' });
    expect(res.status).toBe(401);
  });

  it('stores contact messages and validates them', async () => {
    const ok = await request(app).post('/api/v1/public/contact').send({
      name: 'زائر', email: 'v@example.com', subject: 'استفسار', body: 'هل يمكن لمنظمتنا الانضمام إلى المنصة؟',
    });
    expect(ok.status).toBe(201);
    const bad = await request(app).post('/api/v1/public/contact').send({ name: 'z' });
    expect(bad.status).toBe(422);
  });

  it('lists the public categories', async () => {
    const res = await request(app).get('/api/v1/public/categories');
    expect(res.body.categories.map((c: { code: string }) => c.code)).toContain('WASTE');
  });
});
