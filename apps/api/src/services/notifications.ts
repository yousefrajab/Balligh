import { prisma } from '../db.ts';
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
  | 'chat.message';             // data: { reportId, reference, team }

export async function notify(userId: number | null | undefined, type: NotificationType, data: Record<string, unknown>) {
  if (!userId) return;
  try {
    await prisma.notification.create({ data: { userId, type, data: data as Prisma.InputJsonValue } });
  } catch (err) {
    console.error('notify failed', err);
  }
}
