import { NOTIFICATION_CHANNELS, resolveNotificationPrefs, type NotificationChannel, type NotificationGroup } from '@balligh/shared';
import { config } from '../config.ts';
import { notificationOrigin } from '../lib/origin.ts';
import { prisma } from '../db.ts';
import type { Prisma } from '../generated/prisma/client.ts';
import { sendMail, type DeliveryResult } from '../lib/mailer.ts';
import { compose, type Composed, type NotificationType } from './messages.ts';
import { sendPush } from './push.ts';
import { sendSms } from './sms.ts';
import { sendTelegram } from './telegram.ts';

export type { NotificationType } from './messages.ts';

/**
 * Notifications on every channel the user chose and connected:
 *
 *   in the site (bell) · email (Gmail…) · push on the device · Telegram bot · SMS (important news only)
 *
 * The in-app notification stores `type` + `data` and the web app renders it in the user's language;
 * the other channels share one composed Arabic message (services/messages.ts). Every external delivery
 * is logged, so "why didn't I get it?" has an answer.
 */
const GROUP: Record<NotificationType, NotificationGroup> = {
  'report.received': 'reportUpdates',
  'report.statusChanged': 'reportUpdates',
  'report.categoryChanged': 'reportUpdates',
  'report.analysisDone': 'reportUpdates',
  'report.markedDuplicate': 'reportUpdates',
  'report.confirmed': 'confirmations',
  'chat.message': 'messages',
  'report.urgentInArea': 'teamAlerts',
  'report.reopened': 'teamAlerts',
  'org.added': 'organization',
  'health.alert': 'teamAlerts',
  test: 'reportUpdates',
};

export type ChannelStatus = 'SENT' | 'LOGGED' | 'FAILED' | 'OFF' | 'NOT_CONNECTED';
export type ChannelOutcome = { channel: NotificationChannel; status: ChannelStatus; error?: string };

/** Short words for a push notification. */
const pushBody = (c: Composed) => [c.lines[0], ...c.facts.filter(([k]) => k !== 'رقم البلاغ').slice(0, 1).map(([k, v]) => `${k}: ${v}`)].join(' · ');

/**
 * Notifies a user, honouring their preferences. Never throws: a failed notification must not fail the
 * action that caused it. `force` (the profile's test button) ignores the on/off switches.
 */
export async function notify(userId: number | null | undefined, type: NotificationType, data: Record<string, unknown>, opts: { force?: boolean } = {}): Promise<ChannelOutcome[]> {
  if (!userId) return [];
  try {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { email: true, status: true, notificationPrefs: true, telegramChatId: true, phone: true, phoneVerifiedAt: true, linkOrigin: true },
    });
    if (!user || user.status !== 'ACTIVE') return [];
    const prefs = resolveNotificationPrefs(user.notificationPrefs)[GROUP[type]];
    const on = (c: NotificationChannel) => Boolean(opts.force || prefs[c]);
    // Links open where this person uses the site (their phone, the real domain), never a localhost they cannot reach.
    const origin = notificationOrigin(user.linkOrigin);
    const message = compose(type, data, origin);

    const inApp: ChannelOutcome = { channel: 'inApp', status: type !== 'test' && on('inApp') ? 'SENT' : 'OFF' };
    if (inApp.status === 'SENT') await prisma.notification.create({ data: { userId, type, data: data as Prisma.InputJsonValue } });

    const jobs: [NotificationChannel, () => Promise<DeliveryResult | ChannelStatus>][] = [
      ['email', async () => (on('email') ? sendMail({ to: user.email, subject: message.subject, text: message.lines.join('\n'), link: message.link, composed: message }) : 'OFF')],
      ['push', async () => {
        if (!on('push')) return 'OFF';
        const url = message.link.startsWith(origin) ? message.link.slice(origin.length) || '/' : message.link;
        const n = await sendPush(userId, { title: `${message.emoji} ${message.subject}`, body: pushBody(message), url, tag: `${type}:${data.reportId ?? data.organizationId ?? ''}` });
        return n ? { status: 'SENT' } : 'NOT_CONNECTED';
      }],
      ['telegram', async () => (!on('telegram') ? 'OFF' : user.telegramChatId ? sendTelegram(user.telegramChatId, message) : 'NOT_CONNECTED')],
      // SMS costs money: important news only, and only to a number its owner verified.
      ['sms', async () => (!on('sms') || (message.level === 'info' && !opts.force) ? 'OFF'
        : user.phone && user.phoneVerifiedAt ? sendSms(user.phone, message.sms) : 'NOT_CONNECTED')],
    ];
    const deliver = async (): Promise<ChannelOutcome[]> => {
      const results: ChannelOutcome[] = await Promise.all(jobs.map(async ([channel, run]) => {
        try {
          const r = await run();
          return typeof r === 'string' ? { channel, status: r } : { channel, status: r.status, error: r.error };
        } catch (err) {
          return { channel, status: 'FAILED' as const, error: (err as Error).message.slice(0, 250) };
        }
      }));
      const delivered = results.filter((r) => r.status === 'SENT' || r.status === 'FAILED' || r.status === 'LOGGED');
      if (delivered.length) {
        await prisma.notificationDelivery.createMany({ data: delivered.map((r) => ({ userId, type, channel: r.channel, status: r.status, error: r.error ?? null })) });
      }
      return results;
    };
    // The person acting (a reviewer changing a status, replying…) does not wait for Gmail or Telegram:
    // the bell is updated now and the other channels follow in the background. The profile's test
    // button (force) and the tests wait, to report what happened on each channel.
    if (!opts.force && config.NODE_ENV !== 'test') {
      deliver().catch((err) => console.error('notify delivery failed', err));
      return [inApp];
    }
    const all = [inApp, ...await deliver()];
    return NOTIFICATION_CHANNELS.map((c) => all.find((o) => o.channel === c)!);
  } catch (err) {
    console.error('notify failed', err);
    return [];
  }
}

/**
 * The people responsible for a report: active members of the organization that owns its area, or the
 * platform admins when it is outside every area.
 */
export async function teamOf(reportId: number) {
  const report = await prisma.report.findUnique({ where: { id: reportId }, select: { area: { select: { organizationId: true } } } });
  if (report?.area?.organizationId) {
    const members = await prisma.organizationMember.findMany({
      where: { organizationId: report.area.organizationId, status: 'ACTIVE', user: { status: 'ACTIVE' } }, select: { userId: true },
    });
    return members.map((m) => m.userId);
  }
  return (await prisma.user.findMany({ where: { role: 'ADMIN', status: 'ACTIVE' }, select: { id: true } })).map((u) => u.id);
}

/** Notifies everyone responsible for a report (urgent alerts, reopened reports). */
export async function notifyTeam(reportId: number, type: NotificationType, data: Record<string, unknown>) {
  for (const id of await teamOf(reportId)) await notify(id, type, data);
}
