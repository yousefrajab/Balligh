/**
 * Notifications on the phone and by email: one composed message per event, delivered on every channel the
 * user connected (email, Telegram, SMS for important news only), with linking, verification and a log.
 */
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app.ts';
import { prisma } from '../src/db.ts';
import { outbox } from '../src/lib/mailer.ts';
import { compose } from '../src/services/messages.ts';
import { notify, notifyTeam } from '../src/services/notifications.ts';
import { smsOutbox } from '../src/services/sms.ts';
import { handleUpdate, renderTelegram, telegramOutbox } from '../src/services/telegram.ts';
import { loginAs, photoWithGps } from './helpers.ts';

const app = createApp();
const BUREIJ = { latitude: 31.4502, longitude: 34.4101 };
const citizenId = async () => (await prisma.user.findUniqueOrThrow({ where: { email: 'citizen@balligh.test' } })).id;

/** Asks the API for a Telegram link (refused in tests: no bot is configured). */
const linkTelegram = (cookie: string) => request(app).post('/api/v1/channels/telegram/link').set('Cookie', cookie);

describe('composed messages', () => {
  it('speaks plainly: a resolved report thanks the reporter and asks for a rating', () => {
    const c = compose('report.statusChanged', { reportId: 7, reference: 'BL-2026-000007', to: 'CLOSED', reason: 'رُفعت النفايات' });
    expect(c.subject).toContain('تم حل مشكلتك');
    expect(c.lines.join(' ')).toContain('رُفعت النفايات');
    expect(c.linkLabel).toBe('قيّم الحل');
    expect(c.level).toBe('important');
    expect(c.sms.length).toBeLessThan(160);
  });

  it('a serious classification shows the severity', () => {
    const c = compose('report.analysisDone', { reportId: 7, reference: 'BL-1', category: 'خطر كهربائي', severity: 'CRITICAL' });
    expect(c.level).toBe('important');
    expect(c.facts).toContainEqual(['الخطورة', '🔴 حرجة']);
  });

  it('Telegram gets a button only for a public https address', () => {
    const local = renderTelegram(compose('report.confirmed', { reportId: 1, reference: 'BL-1', count: 2 }));
    expect(local.reply_markup).toBeUndefined();
    expect(local.text).toContain('🔗');
    expect(local.text).toContain('<b>');
  });
});

describe('the report story reaches the reporter', () => {
  it('"we got it, thank you" right after sending, with a rich email', async () => {
    const cookie = await loginAs(app, 'citizen@balligh.test');
    const mails = outbox.length;
    const res = await request(app).post('/api/v1/reports').set('Cookie', cookie)
      .field('description', 'تسرّب مياه عادمة في الشارع الرئيسي منذ يومين').field('latitude', BUREIJ.latitude).field('longitude', BUREIJ.longitude)
      .attach('images', await photoWithGps(71), { filename: 'p.jpg', contentType: 'image/jpeg' });
    expect(res.status).toBe(201);
    const received = outbox.slice(mails).find((m) => m.composed?.title.includes('وصل بلاغك'));
    expect(received?.subject).toContain(res.body.report.reference);
    const n = await prisma.notification.findFirst({ where: { userId: await citizenId(), type: 'report.received' } });
    expect(n?.data).toMatchObject({ reference: res.body.report.reference });
  });
});

describe('Telegram', () => {
  it('links with a one-time Start link, answers /reports, and unlinks with /stop', async () => {
    const cookie = await loginAs(app, 'citizen@balligh.test');
    // Not configured in tests: the API says so…
    expect((await linkTelegram(cookie)).status).toBe(503);
    // …so create the link as the service would and press Start.
    const { createLinkUrl } = await import('../src/services/telegram.ts');
    const { payload } = await createLinkUrl(await citizenId());
    await handleUpdate({ update_id: 1, message: { text: `/start ${payload}`, chat: { id: 555001, type: 'private' }, from: { first_name: 'Ali' } } });
    expect(telegramOutbox.at(-1)?.text).toContain('تم ربط حسابك');
    expect((await request(app).get('/api/v1/channels').set('Cookie', cookie)).body.telegram.linked).toBe(true);

    // The same link cannot be used twice.
    await handleUpdate({ update_id: 2, message: { text: `/start ${payload}`, chat: { id: 555002, type: 'private' } } });
    expect(telegramOutbox.at(-1)?.text).toContain('انتهت صلاحية');

    await handleUpdate({ update_id: 3, message: { text: '/reports', chat: { id: 555001, type: 'private' } } });
    expect(telegramOutbox.at(-1)?.text).toContain('آخر بلاغاتك');

    // A notification now also goes to Telegram.
    const before = telegramOutbox.length;
    await notify(await citizenId(), 'report.statusChanged', { reportId: 1, reference: 'BL-2026-000001', to: 'VERIFIED' });
    expect(telegramOutbox.length).toBe(before + 1);
    expect(telegramOutbox.at(-1)?.text).toContain('تم التحقق من بلاغك');

    await handleUpdate({ update_id: 4, message: { text: '/stop', chat: { id: 555001, type: 'private' } } });
    expect((await prisma.user.findUniqueOrThrow({ where: { id: await citizenId() } })).telegramChatId).toBeNull();
  });

  it('the webhook refuses calls without the secret', async () => {
    expect((await request(app).post('/api/v1/telegram/webhook').send({ update_id: 1 })).status).toBe(401);
  });
});

describe('SMS', () => {
  it('verifies the number with a code before any text message goes to it', async () => {
    const cookie = await loginAs(app, 'citizen@balligh.test');
    const sent = await request(app).post('/api/v1/channels/phone/send-code').set('Cookie', cookie).send({ phone: '059 123 4567' });
    expect(sent.status).toBe(200);
    expect(sent.body.devCode).toMatch(/^\d{6}$/); // no SMS provider in tests: the code is shown
    expect(smsOutbox.at(-1)).toMatchObject({ to: '+970591234567', text: expect.stringContaining(sent.body.devCode) });

    const wrong = sent.body.devCode === '000000' ? '111111' : '000000';
    expect((await request(app).post('/api/v1/channels/phone/verify').set('Cookie', cookie).send({ code: wrong })).status).toBe(422);
    expect((await request(app).post('/api/v1/channels/phone/verify').set('Cookie', cookie).send({ code: sent.body.devCode })).status).toBe(200);
    expect((await request(app).get('/api/v1/channels').set('Cookie', cookie)).body.sms).toMatchObject({ phone: '+970591234567', verified: true });
  });

  it('goes out for important news only (a fix, not a confirmation)', async () => {
    const id = await citizenId();
    let before = smsOutbox.length;
    await notify(id, 'report.statusChanged', { reportId: 1, reference: 'BL-2026-000001', to: 'CLOSED' });
    expect(smsOutbox.length).toBe(before + 1);
    expect(smsOutbox.at(-1)?.text).toContain('تم حل مشكلتك');

    before = smsOutbox.length;
    await notify(id, 'report.confirmed', { reportId: 1, reference: 'BL-2026-000001', count: 4 });
    expect(smsOutbox.length).toBe(before);
  });

  it('refuses a malformed number and asks to wait between codes', async () => {
    const cookie = await loginAs(app, 'citizen@balligh.test');
    expect((await request(app).post('/api/v1/channels/phone/send-code').set('Cookie', cookie).send({ phone: '123' })).status).toBe(422);
    expect((await request(app).post('/api/v1/channels/phone/send-code').set('Cookie', cookie).send({ phone: '+970591234567' })).status).toBe(429);
  });
});

describe('team alerts and the test button', () => {
  it('an urgent report alerts the responsible team', async () => {
    const report = await prisma.report.findFirstOrThrow({ where: { area: { isNot: null } } });
    const reviewer = await prisma.user.findUniqueOrThrow({ where: { email: 'reviewer@balligh.test' } });
    const before = await prisma.notification.count({ where: { userId: reviewer.id, type: 'report.urgentInArea' } });
    await notifyTeam(report.id, 'report.urgentInArea', { reportId: report.id, reference: report.reference, severity: 'CRITICAL', category: 'خطر كهربائي', area: 'مخيم البريج' });
    expect(await prisma.notification.count({ where: { userId: reviewer.id, type: 'report.urgentInArea' } })).toBe(before + 1);
    expect(outbox.at(-1)?.subject).toContain('حرجة');
  });

  it('"send me a test" reports what happened on each channel, and the log keeps it', async () => {
    const cookie = await loginAs(app, 'citizen@balligh.test');
    const res = await request(app).post('/api/v1/channels/test').set('Cookie', cookie);
    expect(res.status).toBe(200);
    const by = Object.fromEntries((res.body.outcomes as { channel: string; status: string }[]).map((o) => [o.channel, o.status]));
    expect(by).toMatchObject({ email: 'LOGGED', telegram: 'NOT_CONNECTED', sms: 'LOGGED', push: 'NOT_CONNECTED' });
    const log = await request(app).get('/api/v1/channels/deliveries').set('Cookie', cookie);
    expect(log.body.deliveries.some((d: { type: string; channel: string }) => d.type === 'test' && d.channel === 'email')).toBe(true);
  });
});
