import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { DEFAULT_NOTIFICATION_PREFS } from '@balligh/shared';
import { createApp } from '../src/app.ts';
import { prisma } from '../src/db.ts';
import { outbox } from '../src/lib/mailer.ts';
import { notify } from '../src/services/notifications.ts';
import { DEV_PASSWORD } from '../prisma/seed.ts';
import { cookieOf, loginAs, photoWithGps } from './helpers.ts';

const app = createApp();

describe('notification preferences', () => {
  it('starts on the defaults and saves changes', async () => {
    const cookie = await loginAs(app, 'citizen@balligh.test');
    const me = await request(app).get('/api/v1/auth/me').set('Cookie', cookie);
    expect(me.body.user.notificationPrefs).toEqual(DEFAULT_NOTIFICATION_PREFS);

    const prefs = { ...DEFAULT_NOTIFICATION_PREFS, messages: { inApp: false, email: false, push: false, telegram: false, sms: false }, confirmations: { inApp: true, email: true, push: true, telegram: true, sms: false } };
    const res = await request(app).put('/api/v1/auth/notification-prefs').set('Cookie', cookie).send(prefs);
    expect(res.status).toBe(200);
    expect(res.body.user.notificationPrefs).toEqual(prefs);
  });

  it('a muted group sends nothing; an email group sends an email', async () => {
    const user = await prisma.user.findUniqueOrThrow({ where: { email: 'citizen@balligh.test' } });
    const before = await prisma.notification.count({ where: { userId: user.id } });
    const mails = outbox.length;

    await notify(user.id, 'chat.message', { reportId: 1, reference: 'BL-2026-000001', team: 'البلدية' }); // muted above
    expect(await prisma.notification.count({ where: { userId: user.id } })).toBe(before);
    expect(outbox.length).toBe(mails);

    await notify(user.id, 'report.confirmed', { reportId: 1, reference: 'BL-2026-000001', count: 3 }); // in-app + email
    expect(await prisma.notification.count({ where: { userId: user.id } })).toBe(before + 1);
    expect(outbox.at(-1)).toMatchObject({ to: 'citizen@balligh.test', subject: expect.stringContaining('BL-2026-000001') });
  });

  it('rejects malformed preferences', async () => {
    const cookie = await loginAs(app, 'citizen@balligh.test');
    expect((await request(app).put('/api/v1/auth/notification-prefs').set('Cookie', cookie).send({ messages: true })).status).toBe(422);
  });
});

describe('account deletion', () => {
  it('needs the password, removes the account and keeps its reports anonymously', async () => {
    const reg = await request(app).post('/api/v1/auth/register')
      .send({ name: 'حساب للحذف', email: 'leaving@balligh.test', password: 'Leaving123', phone: '' });
    expect(reg.status).toBe(201);
    const cookie = cookieOf(reg);
    const report = await request(app).post('/api/v1/reports').set('Cookie', cookie)
      .field('description', 'نفايات متراكمة قرب المدرسة منذ أسبوع').field('latitude', 31.52).field('longitude', 34.45)
      .attach('images', await photoWithGps(9), { filename: 'p.jpg', contentType: 'image/jpeg' });
    expect(report.status).toBe(201);

    expect((await request(app).post('/api/v1/auth/delete-account').set('Cookie', cookie).send({ password: 'wrong' })).status).toBe(400);
    const res = await request(app).post('/api/v1/auth/delete-account').set('Cookie', cookie).send({ password: 'Leaving123' });
    expect(res.status).toBe(200);

    expect(await prisma.user.findUnique({ where: { email: 'leaving@balligh.test' } })).toBeNull();
    const kept = await prisma.report.findUniqueOrThrow({ where: { id: report.body.report.id } });
    expect(kept.authorId).toBeNull();
    expect((await request(app).get('/api/v1/auth/me').set('Cookie', cookie)).body.user).toBeNull();
    expect((await request(app).post('/api/v1/auth/login').send({ email: 'leaving@balligh.test', password: 'Leaving123' })).status).toBe(401);
  });

  it('is refused for a platform admin and for the last manager of an organization', async () => {
    const admin = await loginAs(app, 'admin@balligh.test');
    const a = await request(app).post('/api/v1/auth/delete-account').set('Cookie', admin).send({ password: DEV_PASSWORD });
    expect(a.status).toBe(409);
    expect(a.body.error).toBe('auth.adminCannotDelete');

    const manager = await loginAs(app, 'org@balligh.test');
    const m = await request(app).post('/api/v1/auth/delete-account').set('Cookie', manager).send({ password: DEV_PASSWORD });
    expect(m.status).toBe(409);
    expect(m.body.error).toBe('auth.lastOrgAdmin');
  });
});

describe('password hashing', () => {
  it('an older bcrypt password still signs in, and is upgraded to scrypt on that sign-in', async () => {
    const bcrypt = (await import('bcryptjs')).default;
    await prisma.user.create({ data: { name: 'حساب قديم', email: 'legacy@balligh.test', passwordHash: await bcrypt.hash('Legacy1234', 10) } });
    const res = await request(app).post('/api/v1/auth/login').send({ email: 'legacy@balligh.test', password: 'Legacy1234' });
    expect(res.status).toBe(200);
    const after = await prisma.user.findUniqueOrThrow({ where: { email: 'legacy@balligh.test' } });
    expect(after.passwordHash.startsWith('scrypt$')).toBe(true);
    // …and the new hash works, while a wrong password still fails.
    expect((await request(app).post('/api/v1/auth/login').send({ email: 'legacy@balligh.test', password: 'Legacy1234' })).status).toBe(200);
    expect((await request(app).post('/api/v1/auth/login').send({ email: 'legacy@balligh.test', password: 'Wrong1234' })).status).toBe(401);
  });
});
