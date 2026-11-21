import type { ReportStatus } from '@balligh/shared';
import type { Prisma } from '../generated/prisma/client.ts';
import type { SessionUser } from '../lib/auth.ts';

/**
 * Which reports a reviewer may handle (docs/SPEC.md §2):
 * - system admins: all reports;
 * - organization members: reports inside their organization's areas, plus reports outside every defined area
 *   ("unassigned"), so nothing is lost before areas are drawn.
 */
export function reviewScope(user: SessionUser): Prisma.ReportWhereInput {
  if (user.role === 'ADMIN') return {};
  const orgIds = user.memberships.map((m) => m.organizationId);
  return { OR: [{ areaId: null }, { area: { organizationId: { in: orgIds } } }] };
}

/**
 * Which reports a user may ACT on — change the status, reply to the reporter, add notes and "after"
 * photos, decide duplicates, acknowledge health alerts: only the responsible organization's team (its
 * areas, plus reports outside every area). A system admin oversees: they see every report, but the work
 * belongs to the organizations, so without a membership they act on none (null). An admin who is also a
 * member acts within their organizations only, like any member.
 */
export function actionScope(user: SessionUser): Prisma.ReportWhereInput | null {
  const orgIds = user.memberships.map((m) => m.organizationId);
  if (!orgIds.length) return null;
  return { OR: [{ areaId: null }, { area: { organizationId: { in: orgIds } } }] };
}

/**
 * The team's status changes: one direction only, so the next step is never confused with going back —
 *
 *   NEW → UNDER_REVIEW → VERIFIED (published) → IN_PROGRESS (work started) → CLOSED (resolved)
 *     ↘ REJECTED (→ UNDER_REVIEW to look again)
 *
 * CLOSED is the end for the team: nothing follows it. The only way back is the reporter saying "not
 * fixed" within FEEDBACK_DAYS (services/resolution.ts), which reopens it as IN_PROGRESS on purpose.
 * Reasons are required for rejecting and closing.
 */
export const TRANSITIONS: Record<ReportStatus, ReportStatus[]> = {
  NEW: ['UNDER_REVIEW', 'VERIFIED', 'REJECTED'],
  UNDER_REVIEW: ['VERIFIED', 'REJECTED'],
  // Fixing comes after starting the work: a report is not closed straight from "verified".
  VERIFIED: ['IN_PROGRESS'],
  IN_PROGRESS: ['CLOSED'],
  CLOSED: [],
  REJECTED: ['UNDER_REVIEW'],
  DUPLICATE: ['UNDER_REVIEW'],
};

export const REASON_REQUIRED: ReportStatus[] = ['REJECTED', 'CLOSED'];

export function canTransition(from: ReportStatus, to: ReportStatus) {
  return TRANSITIONS[from].includes(to);
}

/** Verified and closed reports are published, unless a person was seen in the photos (then they stay private). */
export function shouldPublish(status: ReportStatus) {
  return status === 'VERIFIED' || status === 'IN_PROGRESS' || status === 'CLOSED';
}
