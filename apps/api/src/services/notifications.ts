import { resolveNotificationPrefs, type NotificationGroup } from '@balligh/shared';
import { config } from '../config.ts';
import { prisma } from '../db.ts';
import { sendMail } from '../lib/mailer.ts';
import { sendPush } from './push.ts';
import type { Prisma } from '../generated/prisma/client.ts';

/**
 * In-app notifications. `type` + `data` are rendered by the web app (translated there), so the server never
 * stores ready-made text and old notifications follow wording changes.
 */
export type NotificationType =
  | 'report.statusChanged'      // data: { reportId, reference, from, to, reason? }
  | 'report.categoryChanged'    // data: { reportId, reference, category }
  | 'report.confirmed'          // data: { reportId, reference, count }
  | 'report.analysisDone'       // data: { reportId, reference, category }
  | 'report.markedDuplicate'    // data: { reportId, reference, original }
  | 'org.added'                 // data: { organizationId, organization, role }
  | 'chat.message'              // data: { reportId, reference, team }
  | 'report.reopened';          // data: { reportId, reference, comment } — to the responsible team

const GROUP: Record<NotificationType, NotificationGroup> = {
  'report.statusChanged': 'reportUpdates',
  'report.categoryChanged': 'reportUpdates',
  'report.analysisDone': 'reportUpdates',
  'report.markedDuplicate': 'reportUpdates',
  'report.confirmed': 'confirmations',
  'chat.message': 'messages',
  'report.reopened': 'reportUpdates',
  'org.added': 'organization',
};

const STATUS_AR: Record<string, string> = {
  NEW: 'جديد', UNDER_REVIEW: 'قيد المراجعة', VERIFIED: 'موثّق', IN_PROGRESS: 'قيد المعالجة', CLOSED: 'مغلق', REJECTED: 'مرفوض', DUPLICATE: 'مكرر',
};

/** The email version of a notification (Arabic; the in-app one is rendered by the web app). */
export function notificationEmail(type: NotificationType, d: Record<string, unknown>): { subject: string; text: string; link: string } {
  const report = `${config.WEB_ORIGIN}/app/reports/${d.reportId}`;
  switch (type) {
    case 'report.statusChanged':
      return { subject: `تحديث على بلاغك ${d.reference}`, link: report,
        text: `أصبحت حالة بلاغك ${d.reference}: «${STATUS_AR[String(d.to)] ?? d.to}».${d.reason ? ` السبب: ${d.reason}` : ''}` };
    case 'report.categoryChanged':
      return { subject: `تحديث على بلاغك ${d.reference}`, link: report, text: `عدّل المراجع تصنيف بلاغك ${d.reference} إلى «${d.category}».` };
    case 'report.analysisDone':
      return { subject: `حُلّل بلاغك ${d.reference}`, link: report, text: `اكتمل تحليل الصور لبلاغك ${d.reference}.` };
    case 'report.markedDuplicate':
      return { subject: `بلاغك ${d.reference} مكرر`, link: report, text: `رُبط بلاغك ${d.reference} بالبلاغ ${d.original} لأنهما عن المشكلة نفسها. تابع البلاغ الأصلي.` };
    case 'report.confirmed':
      return { subject: `أكّد آخرون بلاغك ${d.reference}`, link: report, text: `أكّد ${d.count} شخص وجود المشكلة في بلاغك ${d.reference}.` };
    case 'chat.message':
      return { subject: `رسالة جديدة بخصوص ${d.reference}`, link: `${config.WEB_ORIGIN}/app/messages/${d.reportId}`, text: `وصلتك رسالة من ${d.team ?? 'الجهة المختصة'} بخصوص بلاغك ${d.reference}.` };
    case 'report.reopened':
      return { subject: `أُعيد فتح البلاغ ${d.reference}`, link: `${config.WEB_ORIGIN}/app/review/${d.reportId}`,
        text: `قال المُبلّغ إن المشكلة في البلاغ ${d.reference} لم تُحل بعد: «${d.comment}». عاد البلاغ إلى «قيد المعالجة».` };
    case 'org.added':
      return { subject: `أُضفت إلى ${d.organization}`, link: `${config.WEB_ORIGIN}/app`, text: `أُضفت إلى منظمة ${d.organization} في بلّغ.` };
  }
}

/**
 * Notifies a user, honouring their preferences: an in-app notification and/or an email per group.
 * Never throws: a failed notification must not fail the action that caused it.
 */
export async function notify(userId: number | null | undefined, type: NotificationType, data: Record<string, unknown>) {
  if (!userId) return;
  try {
    const user = await prisma.user.findUnique({ where: { id: userId }, select: { email: true, status: true, notificationPrefs: true } });
    if (!user || user.status !== 'ACTIVE') return;
    const prefs = resolveNotificationPrefs(user.notificationPrefs)[GROUP[type]];
    if (prefs.inApp) await prisma.notification.create({ data: { userId, type, data: data as Prisma.InputJsonValue } });
    const message = notificationEmail(type, data);
    if (prefs.email) await sendMail({ to: user.email, ...message });
    if (prefs.push) {
      // Same words as the email; the link is opened inside the site (relative path).
      const url = message.link.startsWith(config.WEB_ORIGIN) ? message.link.slice(config.WEB_ORIGIN.length) || '/' : message.link;
      await sendPush(userId, { title: message.subject, body: message.text, url, tag: `${type}:${data.reportId ?? data.organizationId ?? ''}` });
    }
  } catch (err) {
    console.error('notify failed', err);
  }
}
