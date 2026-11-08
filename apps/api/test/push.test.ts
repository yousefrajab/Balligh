import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { DEFAULT_NOTIFICATION_PREFS } from '@balligh/shared';
import { createApp } from '../src/app.ts';
import { prisma } from '../src/db.ts';
import { notify } from '../src/services/notifications.ts';
import { pushOutbox } from '../src/services/push.ts';
import { loginAs } from './helpers.ts';

const app = createApp();
const device = (n: number) => ({
  endpoint: `https://fcm.googleapis.com/fcm/send/test-device-${n}`,
  keys: { p256dh: 'BOr6w0nYfXuD5hJ6r0kq-test-p256dh-key', auth: 'test-auth-secret' },
});

describe('Web Push (notifications with the site closed)', () => {
  it('a signed-in user registers a device; visitors cannot', async () => {
    expect((await request(app).post('/api/v1/push/subscribe').send(device(1))).status).toBe(401);
    const cookie = await loginAs(app, 'reviewer@balligh.test');
    const res = await request(app).post('/api/v1/push/subscribe').set('Cookie', cookie).send(device(1));
    expect(res.status).toBe(201);
    // Registering the same device again does not duplicate it.
    await request(app).post('/api/v1/push/subscribe').set('Cookie', cookie).send(device(1));
    expect(await prisma.pushSubscription.count({ where: { endpoint: device(1).endpoint } })).toBe(1);
  });

  it('refuses endpoints that are not https', async () => {
    const cookie = await loginAs(app, 'reviewer@balligh.test');
    const res = await request(app).post('/api/v1/push/subscribe').set('Cookie', cookie)
      .send({ ...device(9), endpoint: 'http://attacker.example/collect' });
    expect(res.status).toBe(422);
  });

  it('a notification reaches every device of the user, with a link inside the site', async () => {
    const cookie = await loginAs(app, 'reviewer@balligh.test');
    await request(app).post('/api/v1/push/subscribe').set('Cookie', cookie).send(device(2));
    const user = await prisma.user.findUniqueOrThrow({ where: { email: 'reviewer@balligh.test' } });
    await prisma.user.update({ where: { id: user.id }, data: { notificationPrefs: DEFAULT_NOTIFICATION_PREFS } });
    const before = pushOutbox.length;

    await notify(user.id, 'report.statusChanged', { reportId: 7, reference: 'BL-2026-000007', from: 'NEW', to: 'IN_PROGRESS', reason: null });
    const sent = pushOutbox.slice(before);
    expect(sent.map((s) => s.endpoint).sort()).toEqual([device(1).endpoint, device(2).endpoint]);
    expect(sent[0].message).toMatchObject({ title: expect.stringContaining('BL-2026-000007'), url: '/app/reports/7' });
    expect(sent[0].message.body).toContain('قيد المعالجة');
  });

  it('respects the "on the device" switch per group', async () => {
    const user = await prisma.user.findUniqueOrThrow({ where: { email: 'reviewer@balligh.test' } });
    await prisma.user.update({ where: { id: user.id }, data: { notificationPrefs: { ...DEFAULT_NOTIFICATION_PREFS, messages: { inApp: true, email: false, push: false } } } });
    const before = pushOutbox.length;
    await notify(user.id, 'chat.message', { reportId: 7, reference: 'BL-2026-000007', team: 'البلدية' });
    expect(pushOutbox.length).toBe(before);
  });

  it('sends a test notification and removes a device on request', async () => {
    const cookie = await loginAs(app, 'reviewer@balligh.test');
    const test = await request(app).post('/api/v1/push/test').set('Cookie', cookie);
    expect(test.body.sent).toBe(2);
    await request(app).post('/api/v1/push/unsubscribe').set('Cookie', cookie).send({ endpoint: device(2).endpoint });
    expect(await prisma.pushSubscription.count({ where: { endpoint: device(2).endpoint } })).toBe(0);
  });

  it('publishes whether push is available', async () => {
    const res = await request(app).get('/api/v1/push/key');
    expect(res.status).toBe(200);
    expect(typeof res.body.enabled).toBe('boolean');
  });
});
