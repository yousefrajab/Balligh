/**
 * Closing the loop: the team shows the fixed place ("after" photos, checked by the AI against "before"),
 * and the reporter confirms it is fixed (with a rating) or says it is not, which reopens the report.
 */
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { config } from '../config.ts';
import { prisma } from '../db.ts';
import { Prisma } from '../generated/prisma/client.ts';
import { HttpError } from '../lib/errors.ts';
import { checkResolution } from './ai/resolution.ts';
import { imageForAnalysis, storeReportImage, UPLOAD_ROOT } from './images.ts';
import { notify } from './notifications.ts';

/** The reporter can answer for 30 days after closing, once per closing. */
export const FEEDBACK_DAYS = 30;
export const MAX_AFTER_PHOTOS = 4;

type ForFeedback = { status: string; closedAt: Date | null; feedback: { createdAt: Date }[] };

export function canGiveFeedback(r: ForFeedback, now = new Date()) {
  if (r.status !== 'CLOSED' || !r.closedAt) return false;
  if (now.getTime() - r.closedAt.getTime() > FEEDBACK_DAYS * 86_400_000) return false;
  return !r.feedback.some((f) => f.createdAt >= r.closedAt!);
}

/** Stores "after" photos, then compares them with the report photos (in the background with live Gemini). */
export async function addResolutionImages(reportId: number, files: Buffer[], userId: number) {
  const report = await prisma.report.findUniqueOrThrow({ where: { id: reportId }, include: { images: { orderBy: { sortOrder: 'asc' } }, resolutionImages: true } });
  if (!['VERIFIED', 'IN_PROGRESS', 'CLOSED'].includes(report.status)) throw HttpError.conflict('reports.resolutionNotAllowed');
  if (!files.length) throw HttpError.badRequest('reports.imageRequired');
  if (report.resolutionImages.length + files.length > MAX_AFTER_PHOTOS) throw HttpError.badRequest('reports.tooManyImages');

  const stored = [];
  for (const f of files) stored.push(await storeReportImage(f));
  await prisma.resolutionImage.createMany({
    data: stored.map((s) => ({ reportId, path: s.path, thumbPath: s.thumbPath, width: s.width, height: s.height, sizeBytes: s.sizeBytes, uploadedById: userId })),
  });

  const job = (async () => {
    const before = await Promise.all(report.images.slice(0, 3).map(async (i) => imageForAnalysis(await readFile(path.join(UPLOAD_ROOT, i.path)))));
    const after = await Promise.all(stored.slice(0, 3).map((s) => imageForAnalysis(s.jpeg)));
    const check = await checkResolution({ before, after, problem: report.summary ?? report.description });
    await prisma.report.update({ where: { id: reportId }, data: { resolutionCheck: (check ?? { failed: true, at: new Date().toISOString() }) as Prisma.InputJsonValue } });
  })().catch((err) => console.error('resolution check failed', reportId, err));
  if (config.AI_MODE === 'mock' || !config.GEMINI_API_KEY) await job;
}

export async function removeResolutionImage(imageId: number) {
  const img = await prisma.resolutionImage.findUnique({ where: { id: imageId } });
  if (!img) throw HttpError.notFound();
  await prisma.resolutionImage.delete({ where: { id: imageId } });
  // The check was about a set of photos that changed.
  await prisma.report.update({ where: { id: img.reportId }, data: { resolutionCheck: Prisma.DbNull } });
  return img.reportId;
}

/**
 * The reporter's answer. "Fixed" records the rating; "not fixed" (a short explanation is required)
 * reopens the report as in progress and tells the responsible team.
 */
export async function submitFeedback(reportId: number, userId: number | null, input: { resolved: boolean; rating?: number; comment?: string }) {
  const report = await prisma.report.findUniqueOrThrow({
    where: { id: reportId },
    include: { feedback: { select: { createdAt: true } }, area: { select: { organizationId: true } } },
  });
  if (!canGiveFeedback(report)) throw HttpError.conflict('reports.feedbackClosed');
  const comment = input.comment?.trim() || null;
  if (!input.resolved && (!comment || comment.length < 5)) throw HttpError.badRequest('reports.reopenReasonRequired');

  await prisma.reportFeedback.create({
    data: { reportId, userId, resolved: input.resolved, rating: input.resolved ? input.rating ?? null : null, comment },
  });
  if (input.resolved) return;

  await prisma.$transaction([
    prisma.report.update({ where: { id: reportId }, data: { status: 'IN_PROGRESS', closedAt: null, closeReason: null, reopenCount: { increment: 1 }, isPubliclyVisible: true } }),
    prisma.reportStatusHistory.create({ data: { reportId, fromStatus: 'CLOSED', toStatus: 'IN_PROGRESS', userId, reason: `أعاد المُبلّغ فتح البلاغ: ${comment}` } }),
  ]);
  // Everyone who can act on it: the area's organization team, or the system admins for reports outside every area.
  const staff = report.area?.organizationId
    ? await prisma.organizationMember.findMany({ where: { organizationId: report.area.organizationId, status: 'ACTIVE' }, select: { userId: true } })
    : await prisma.user.findMany({ where: { role: 'ADMIN', status: 'ACTIVE' }, select: { id: true } }).then((u) => u.map((x) => ({ userId: x.id })));
  for (const s of staff) await notify(s.userId, 'report.reopened', { reportId, reference: report.reference, comment });
}

/** What every view shows about the closing: after photos, the AI check, and the reporter's answers. */
export function resolutionView(
  r: { status: string; closedAt: Date | null; reopenCount: number; resolutionCheck: unknown; resolutionImages: { id: number; path: string; thumbPath: string; width: number; height: number }[]; feedback: { createdAt: Date; resolved: boolean; rating: number | null; comment: string | null }[] },
  opts: { publicView?: boolean } = {},
) {
  const check = r.resolutionCheck as { containsPeople?: boolean; failed?: boolean } | null;
  // Public pages show "after" photos only when the AI checked them and saw nobody in them.
  const hideImages = opts.publicView && (!check || check.failed || check.containsPeople !== false);
  return {
    afterImages: hideImages ? [] : r.resolutionImages.map((i) => ({ id: i.id, url: `/uploads/${i.path}`, thumbUrl: `/uploads/${i.thumbPath}`, width: i.width, height: i.height })),
    resolutionCheck: check && !check.failed ? check : null,
    reopenCount: r.reopenCount,
    feedback: opts.publicView
      ? summary(r.feedback)
      : r.feedback.map((f) => ({ resolved: f.resolved, rating: f.rating, comment: f.comment, createdAt: f.createdAt })),
    canGiveFeedback: opts.publicView ? false : canGiveFeedback(r),
  };
}

/** Public pages: only the latest answer, without its comment. */
function summary(list: { resolved: boolean; rating: number | null; createdAt: Date }[]) {
  const latest = [...list].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())[0];
  return latest ? [{ resolved: latest.resolved, rating: latest.rating, comment: null, createdAt: latest.createdAt }] : [];
}
