/**
 * Deleting things, carefully.
 *
 * Reports — a soft delete: `deletedAt` hides the report everywhere (lists, map, statistics, exports;
 * see the filter in db.ts) while the record stays, so an admin can restore it from the trash or, only
 * then, delete it for good (with its photos on disk).
 *
 * Accounts — a real delete of the person's data. Reports, notes and messages they wrote stay as
 * anonymous records (author set to null), because an organization may already be acting on them.
 */
import { unlink } from 'node:fs/promises';
import path from 'node:path';
import { prisma } from '../db.ts';
import { clearCache } from '../lib/cache.ts';
import { HttpError } from '../lib/errors.ts';
import { UPLOAD_ROOT } from './images.ts';

export type DeletedBy = 'AUTHOR' | 'ADMIN';

export async function softDeleteReport(reportId: number, by: DeletedBy) {
  await prisma.report.update({ where: { id: reportId }, data: { deletedAt: new Date(), deletedBy: by } });
  clearCache('public:'); // the public map and numbers must not keep showing it
}

/** A report in the trash (null if it is not deleted). */
export const trashedReport = (id: number) => prisma.report.findFirst({ where: { id, deletedAt: { not: null } } });

export async function restoreReport(reportId: number) {
  await prisma.report.update({ where: { id: reportId }, data: { deletedAt: null, deletedBy: null } });
  clearCache('public:');
}

/** Gone for good: the record, everything attached to it (cascade), and its photo files. */
export async function purgeReport(reportId: number) {
  const [images, after] = await Promise.all([
    prisma.reportImage.findMany({ where: { reportId }, select: { path: true, thumbPath: true } }),
    prisma.resolutionImage.findMany({ where: { reportId }, select: { path: true, thumbPath: true } }),
  ]);
  await prisma.report.delete({ where: { id: reportId } });
  await Promise.all([...images, ...after].flatMap((i) => [i.path, i.thumbPath]).map(async (p) => {
    const file = path.resolve(UPLOAD_ROOT, p);
    if (file.startsWith(UPLOAD_ROOT + path.sep)) await unlink(file).catch(() => undefined); // never outside uploads/
  }));
}

/**
 * Deletes an account. Refused for platform admins (demote first) and for the last manager of an
 * organization (it would be left without anyone able to run it).
 */
export async function deleteUserAccount(userId: number) {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { id: true, role: true } });
  if (!user) throw HttpError.notFound();
  if (user.role === 'ADMIN') throw HttpError.conflict('auth.adminCannotDelete');
  const managed = await prisma.organizationMember.findMany({ where: { userId, role: 'ORG_ADMIN', status: 'ACTIVE' }, select: { organizationId: true } });
  for (const { organizationId } of managed) {
    const others = await prisma.organizationMember.count({ where: { organizationId, role: 'ORG_ADMIN', status: 'ACTIVE', userId: { not: userId } } });
    if (others === 0) throw HttpError.conflict('auth.lastOrgAdmin');
  }
  // Reports, notes and messages keep their content with the author set to null (onDelete: SetNull);
  // tokens, memberships, notifications and confirmations are removed with the user (onDelete: Cascade).
  await prisma.user.delete({ where: { id: userId } });
}
