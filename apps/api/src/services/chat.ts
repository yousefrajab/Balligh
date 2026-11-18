import { prisma } from '../db.ts';
import type { MessageSide, Prisma } from '../generated/prisma/client.ts';
import type { SessionUser } from '../lib/auth.ts';
import { HttpError } from '../lib/errors.ts';
import { publish } from '../lib/events.ts';
import { notify } from './notifications.ts';
import { actionScope, reviewScope } from './review.ts';

/**
 * Conversations between a reporter and the team responsible for the report's area.
 * - The reporter talks to "the team", seeing only staff first names and the organization.
 * - Staff are the active members of the organization owning the area (or system admins for reports
 *   outside every area), i.e. exactly who can review the report.
 */

export type Side = 'REPORTER' | 'STAFF';

/** Which side of the conversation this user is on for this report, or 404 if neither. */
export async function sideFor(user: SessionUser, reportId: number): Promise<Side> {
  const report = await prisma.report.findUnique({ where: { id: reportId }, select: { authorId: true } });
  if (!report) throw HttpError.notFound('reports.notFound');
  if (report.authorId === user.id) return 'REPORTER';
  const inScope = await prisma.report.count({ where: { AND: [{ id: reportId }, reviewScope(user)] } });
  if (inScope && (user.role === 'ADMIN' || user.memberships.length)) return 'STAFF';
  throw HttpError.notFound('reports.notFound');
}

/**
 * The staff side may write (reply, mark as read) only when the user belongs to the responsible team:
 * a system admin reads conversations to oversee them, but does not speak for an organization.
 */
export async function canWriteAsStaff(user: SessionUser, reportId: number) {
  const scope = actionScope(user);
  return !!scope && (await prisma.report.count({ where: { AND: [{ id: reportId }, scope] } })) > 0;
}

/** Everyone on the staff side: the owning organization's active members, or admins when no area applies. */
export async function staffIds(reportId: number) {
  const report = await prisma.report.findUniqueOrThrow({ where: { id: reportId }, select: { area: { select: { organizationId: true } } } });
  const orgId = report.area?.organizationId;
  const users = orgId
    ? await prisma.organizationMember.findMany({ where: { organizationId: orgId, status: 'ACTIVE', user: { status: 'ACTIVE' } }, select: { userId: true } })
    : await prisma.user.findMany({ where: { role: 'ADMIN', status: 'ACTIVE' }, select: { id: true } }).then((r) => r.map((u) => ({ userId: u.id })));
  return users.map((u) => u.userId);
}

export async function teamName(reportId: number) {
  const r = await prisma.report.findUniqueOrThrow({ where: { id: reportId }, select: { area: { select: { organization: { select: { name: true } } } } } });
  return r.area?.organization?.name ?? 'فريق بلّغ';
}

const firstName = (name?: string | null) => (name ?? '').trim().split(/\s+/)[0] || null;

export async function sendMessage(reportId: number, side: MessageSide, body: string, opts: { senderId?: number; aiAssisted?: boolean } = {}) {
  const now = new Date();
  const [message] = await prisma.$transaction([
    prisma.reportMessage.create({ data: { reportId, side, body, senderId: opts.senderId ?? null, aiAssisted: !!opts.aiAssisted } }),
    prisma.reportConversation.upsert({
      where: { reportId },
      create: {
        reportId, messageCount: 1, lastMessageAt: now, lastMessageSide: side,
        // Writing a message means you have read everything before it.
        ...(side === 'REPORTER' ? { reporterLastReadAt: now } : side === 'STAFF' ? { staffLastReadAt: now } : {}),
      },
      update: {
        messageCount: { increment: 1 }, lastMessageAt: now, lastMessageSide: side,
        ...(side === 'REPORTER' ? { reporterLastReadAt: now } : side === 'STAFF' ? { staffLastReadAt: now } : {}),
      },
    }),
  ]);

  const report = await prisma.report.findUniqueOrThrow({ where: { id: reportId }, select: { authorId: true, reference: true } });
  const staff = await staffIds(reportId);
  publish([...(report.authorId ? [report.authorId] : []), ...staff], { type: 'message', reportId, messageId: message.id, side });
  if (side === 'STAFF') {
    await notify(report.authorId, 'chat.message', { reportId, reference: report.reference, team: await teamName(reportId) });
  }
  return message;
}

/** Status changes appear in the conversation too, so the thread tells the whole story. */
export async function systemMessage(reportId: number, body: string) {
  return sendMessage(reportId, 'SYSTEM', body);
}

export async function listMessages(reportId: number, viewer: Side, viewerId: number) {
  const [messages, conversation, team] = await Promise.all([
    prisma.reportMessage.findMany({
      where: { reportId }, orderBy: { id: 'asc' }, take: 500,
      include: { sender: { select: { id: true, name: true } } },
    }),
    prisma.reportConversation.findUnique({ where: { reportId } }),
    teamName(reportId),
  ]);
  return {
    team,
    // Read receipts: the other side's last read time.
    otherReadAt: viewer === 'REPORTER' ? conversation?.staffLastReadAt ?? null : conversation?.reporterLastReadAt ?? null,
    messages: messages.map((m) => ({
      id: m.id,
      side: m.side,
      body: m.body,
      createdAt: m.createdAt,
      mine: m.senderId === viewerId,
      aiAssisted: viewer === 'STAFF' ? m.aiAssisted : undefined,
      // Reporters see the staff member's first name and the team; staff see full names.
      sender: m.side === 'SYSTEM' ? null : m.side === 'STAFF'
        ? (viewer === 'STAFF' ? m.sender?.name ?? null : firstName(m.sender?.name))
        : m.sender?.name ?? 'المُبلّغ',
    })),
  };
}

export async function markRead(reportId: number, side: Side) {
  const now = new Date();
  await prisma.reportConversation.upsert({
    where: { reportId },
    create: { reportId, ...(side === 'REPORTER' ? { reporterLastReadAt: now } : { staffLastReadAt: now }) },
    update: side === 'REPORTER' ? { reporterLastReadAt: now } : { staffLastReadAt: now },
  });
  const report = await prisma.report.findUniqueOrThrow({ where: { id: reportId }, select: { authorId: true } });
  // Tell the other side (read receipts).
  publish(side === 'REPORTER' ? await staffIds(reportId) : report.authorId ? [report.authorId] : [], { type: 'read', reportId, side });
}

/** Conversations visible to this user: their own reports, plus (for staff) those in their scope. */
function inboxWhere(user: SessionUser, as: Side): Prisma.ReportConversationWhereInput {
  return as === 'REPORTER'
    ? { messageCount: { gt: 0 }, report: { authorId: user.id } }
    : { messageCount: { gt: 0 }, report: { AND: [reviewScope(user), { authorId: { not: user.id } }] } };
}

const unreadFilter = (as: Side): Prisma.ReportConversationWhereInput => (as === 'REPORTER'
  ? { lastMessageSide: 'STAFF', OR: [{ reporterLastReadAt: null }, { reporterLastReadAt: { lt: prisma.reportConversation.fields.lastMessageAt } }] }
  : { lastMessageSide: 'REPORTER', OR: [{ staffLastReadAt: null }, { staffLastReadAt: { lt: prisma.reportConversation.fields.lastMessageAt } }] });

export async function inbox(user: SessionUser, as: Side, opts: { unread?: boolean } = {}) {
  const where: Prisma.ReportConversationWhereInput = { AND: [inboxWhere(user, as), ...(opts.unread ? [unreadFilter(as)] : [])] };
  const rows = await prisma.reportConversation.findMany({
    where, orderBy: { lastMessageAt: 'desc' }, take: 100,
    include: {
      report: {
        select: {
          id: true, reference: true, status: true, summary: true, description: true,
          category: { select: { nameAr: true, color: true } },
          area: { select: { name: true, organization: { select: { name: true } } } },
          author: { select: { name: true } },
          images: { select: { thumbPath: true }, orderBy: { sortOrder: 'asc' }, take: 1 },
          messages: { orderBy: { id: 'desc' }, take: 1, select: { body: true, side: true, createdAt: true } },
        },
      },
    },
  });
  return rows.map((c) => {
    const myRead = as === 'REPORTER' ? c.reporterLastReadAt : c.staffLastReadAt;
    const fromOther = as === 'REPORTER' ? c.lastMessageSide === 'STAFF' : c.lastMessageSide === 'REPORTER';
    return {
      reportId: c.report.id,
      reference: c.report.reference,
      status: c.report.status,
      title: c.report.category?.nameAr ?? 'بلاغ',
      color: c.report.category?.color ?? '#94a3b8',
      counterpart: as === 'REPORTER' ? c.report.area?.organization?.name ?? 'فريق بلّغ' : c.report.author?.name ?? 'مُبلّغ',
      area: c.report.area?.name ?? null,
      thumbUrl: c.report.images[0] ? `/uploads/${c.report.images[0].thumbPath}` : null,
      last: c.report.messages[0] ?? null,
      lastMessageAt: c.lastMessageAt,
      unread: fromOther && (!myRead || (c.lastMessageAt !== null && myRead < c.lastMessageAt)),
    };
  });
}

export async function unreadCount(user: SessionUser) {
  const [reporter, staff] = await Promise.all([
    prisma.reportConversation.count({ where: { AND: [inboxWhere(user, 'REPORTER'), unreadFilter('REPORTER')] } }),
    user.role === 'ADMIN' || user.memberships.length
      ? prisma.reportConversation.count({ where: { AND: [inboxWhere(user, 'STAFF'), unreadFilter('STAFF')] } })
      : 0,
  ]);
  return { reporter, staff, total: reporter + staff };
}
