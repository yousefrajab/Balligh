import { readFile } from 'node:fs/promises';
import path from 'node:path';
import type { CreateReportInput } from '@balligh/shared';
import { config } from '../config.ts';
import { prisma } from '../db.ts';
import type { Prisma, ReportStatus } from '../generated/prisma/client.ts';
import { createOneTimeToken, type SessionUser } from '../lib/auth.ts';
import { HttpError } from '../lib/errors.ts';
import { analyze, NOT_A_PROBLEM } from './ai.ts';
import { detectDuplicates } from './duplicates.ts';
import { notify, notifyTeam } from './notifications.ts';
import { boundingBox, distanceMeters, pointInGeoJson, roundForPublic } from './geo.ts';
import { storeReportImage, UPLOAD_ROOT, type StoredImage } from './images.ts';
import { computePriority } from './priority.ts';
import { getSettings, type Settings } from './settings.ts';
import { resolutionView } from './resolution.ts';

/** Statuses that still need attention (used for "nearby open reports" and duplicates). */
export const OPEN_STATUSES: ReportStatus[] = ['NEW', 'UNDER_REVIEW', 'VERIFIED', 'IN_PROGRESS'];

export const reportInclude = {
  category: { select: { id: true, code: true, nameAr: true, nameEn: true, color: true, icon: true } },
  area: { select: { id: true, name: true, type: true } },
  images: { orderBy: { sortOrder: 'asc' as const } },
  resolutionImages: { orderBy: { id: 'asc' as const } },
  feedback: { orderBy: { createdAt: 'asc' as const }, select: { createdAt: true, resolved: true, rating: true, comment: true } },
} satisfies Prisma.ReportInclude;

// ───────────────────────── Create ─────────────────────────

/**
 * Creates a report from an account (`user`) or from a visitor without one (`user` null). A visitor's
 * report gets a private tracking token (returned once, stored hashed) instead of an author.
 */
export async function createReport(user: SessionUser | null, input: CreateReportInput, files: Buffer[]) {
  if (files.length === 0) throw HttpError.badRequest('reports.imageRequired');
  const settings = await getSettings();

  if (user) {
    const recent = await prisma.report.count({
      where: { authorId: user.id, createdAt: { gte: new Date(Date.now() - 3600_000) } },
    });
    if (recent >= settings['reports.maxPerHour']) throw HttpError.tooMany('reports.tooManyReports');
  }
  const tracking = user ? null : createOneTimeToken();

  let chosenCategoryId: number | null = null;
  if (input.categoryCode) {
    const cat = await prisma.category.findFirst({ where: { code: input.categoryCode, isActive: true } });
    if (!cat) throw HttpError.badRequest('reports.unknownCategory');
    chosenCategoryId = cat.id;
  }

  const images: StoredImage[] = [];
  for (const file of files) images.push(await storeReportImage(file));

  const area = await findArea(input.latitude, input.longitude);
  const pub = roundForPublic(input.latitude, input.longitude, publicGridMeters(settings, area?.type));

  const report = await prisma.$transaction(async (tx) => {
    const created = await tx.report.create({
      data: {
        reference: `TMP-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
        authorId: user?.id ?? null,
        trackingTokenHash: tracking?.tokenHash ?? null,
        description: input.description,
        descriptionOrigin: input.descriptionOrigin ?? 'USER',
        categoryId: chosenCategoryId,
        latitude: input.latitude,
        longitude: input.longitude,
        publicLatitude: pub.lat,
        publicLongitude: pub.lng,
        accuracyMeters: input.accuracy ? Math.round(input.accuracy) : null,
        areaId: area?.id ?? null,
        observedAt: input.observedAt ?? new Date(),
        images: { create: images.map((img, i) => ({ path: img.path, thumbPath: img.thumbPath, width: img.width, height: img.height, sizeBytes: img.sizeBytes, phash: img.phash, sortOrder: i })) },
        history: { create: { toStatus: 'NEW', userId: user?.id ?? null } },
      },
    });
    return tx.report.update({
      where: { id: created.id },
      data: { reference: `BL-${new Date().getFullYear()}-${String(created.id).padStart(6, '0')}` },
    });
  });

  await recomputePriority(report.id);
  // "We got it, thank you": the first message of the report's story (a visitor has the tracking page instead).
  await notify(user?.id, 'report.received', {
    reportId: report.id, reference: report.reference,
    category: chosenCategoryId ? (await prisma.category.findUnique({ where: { id: chosenCategoryId }, select: { nameAr: true } }))?.nameAr ?? null : null,
  });

  // Analysis: awaited in mock mode (instant, deterministic for tests); in the background with real Gemini.
  const job = runAnalysis(report.id, images.map((i) => i.jpeg)).catch((err) => console.error('analysis failed', report.id, err));
  if (config.AI_MODE === 'mock' || !config.GEMINI_API_KEY) await job;

  return Object.assign(report, { trackingToken: tracking?.token ?? null });
}

/**
 * The area (neighbourhood / camp / displacement site) that contains the point, if any.
 * Areas may nest (a camp inside a city): the smallest containing area wins, so the more specific one
 * decides who reviews the report and how sensitive the location is.
 */
/** The public grid for a place: coarser inside camps and displacement sites (tents are metres apart). */
export function publicGridMeters(settings: Pick<Settings, 'privacy.publicRoundingMeters' | 'privacy.campRoundingMeters'>, areaType?: string | null) {
  const base = settings['privacy.publicRoundingMeters'];
  return areaType === 'CAMP' || areaType === 'DISPLACEMENT_SITE' ? Math.max(base, settings['privacy.campRoundingMeters']) : base;
}

/** Public times are given to the hour: the minute a report was sent says when someone stood there. */
export const toHour = (d: Date) => new Date(Math.floor(d.getTime() / 3_600_000) * 3_600_000);

export async function findArea(lat: number, lng: number) {
  const candidates = await prisma.area.findMany({
    where: { minLat: { lte: lat }, maxLat: { gte: lat }, minLng: { lte: lng }, maxLng: { gte: lng } },
  });
  const size = (a: (typeof candidates)[number]) => (Number(a.maxLat) - Number(a.minLat)) * (Number(a.maxLng) - Number(a.minLng));
  return candidates.filter((a) => pointInGeoJson(lat, lng, a.polygon)).sort((a, b) => size(a) - size(b))[0] ?? null;
}

// ───────────────────────── AI analysis ─────────────────────────

/** Analyses a report with image + text, stores the analysis, and fills the suggested fields. */
export async function runAnalysis(reportId: number, jpegs?: Buffer[]) {
  const report = await prisma.report.findUniqueOrThrow({ where: { id: reportId }, include: { images: { orderBy: { sortOrder: 'asc' } } } });
  const buffers = jpegs ?? (await Promise.all(report.images.map((i) => readFile(path.join(UPLOAD_ROOT, i.path)))));
  const categories = await prisma.category.findMany({ where: { isActive: true, code: { not: 'OTHER' } }, orderBy: { sortOrder: 'asc' } });
  const other = await prisma.category.findUnique({ where: { code: 'OTHER' } });
  const settings = await getSettings();

  const method = buffers.length ? 'IMAGE_TEXT' : 'TEXT';
  const result = await analyze({
    method,
    images: buffers.slice(0, 3).map((data) => ({ data, mimeType: 'image/jpeg' })),
    description: report.description,
    categories: other ? [...categories, other] : categories,
    // The reporter is watching the page: low thinking answers in seconds (default thinking took ~40 s on
    // the free tier) with the same category on clear reports. Research experiments set their own.
    thinking: 'low',
  });

  // The last successful answer before this one (to tell apart news from a repeat).
  const previous = await prisma.aiAnalysis.findFirst({ where: { reportId, status: 'DONE' }, orderBy: { id: 'desc' }, select: { categoryCode: true, severity: true } });

  if (!result.ok) {
    await prisma.$transaction([
      prisma.aiAnalysis.create({ data: { reportId, method, model: result.model, status: 'FAILED', error: result.error, latencyMs: result.latencyMs, rawResponse: toJson(result.raw), needsHumanReview: true, reviewReasons: ['failed'] } }),
      prisma.report.update({ where: { id: reportId }, data: { aiStatus: 'FAILED' } }),
    ]);
    await detectDuplicatesSafely(reportId);
    return null;
  }

  const a = result.analysis;
  const suggested = a.category !== NOT_A_PROBLEM ? await prisma.category.findUnique({ where: { code: a.category } }) : null;
  const confident = a.confidence >= settings['ai.minConfidence'];
  const reasons = humanReviewReasons(a, confident, report.categoryId, suggested?.id ?? null);

  await prisma.$transaction([
    prisma.aiAnalysis.create({
      data: {
        reportId, method, model: result.model, status: 'DONE', categoryCode: a.category, confidence: a.confidence,
        severity: a.severity, summary: a.summary_ar, hazards: a.hazards, keywords: a.keywords,
        imageTextConsistent: a.image_text_consistent, containsPeople: a.contains_people_or_faces,
        rawResponse: toJson(result.raw), latencyMs: result.latencyMs,
        needsHumanReview: reasons.length > 0, reviewReasons: reasons,
      },
    }),
    prisma.report.update({
      where: { id: reportId },
      data: {
        aiStatus: 'DONE',
        summary: a.summary_ar,
        severity: a.severity,
        // Keep the reporter's own choice; otherwise pre-fill the AI suggestion when it is confident enough.
        ...(report.categoryId === null && suggested && confident ? { categoryId: suggested.id } : {}),
      },
    }),
  ]);
  await recomputePriority(reportId);
  await detectDuplicatesSafely(reportId);
  // Re-analysing with the same answer is not news: the reporter hears again only when the type or the
  // severity changed, and the team's urgent alert goes out only when the report first becomes serious.
  const serious = (sev?: string | null) => sev === 'HIGH' || sev === 'CRITICAL';
  const changed = !previous || previous.categoryCode !== a.category || previous.severity !== a.severity;
  if (changed) {
    await notify(report.authorId, 'report.analysisDone', {
      reportId, reference: report.reference, category: suggested?.nameAr ?? null, severity: a.severity,
    });
  }
  // A serious problem: tell the responsible team at once, on every channel they connected.
  if (serious(a.severity) && !serious(previous?.severity)) {
    const where = await prisma.report.findUnique({ where: { id: reportId }, select: { area: { select: { name: true } }, category: { select: { nameAr: true } } } });
    await notifyTeam(reportId, 'report.urgentInArea', {
      reportId, reference: report.reference, severity: a.severity, category: where?.category?.nameAr ?? suggested?.nameAr ?? null, area: where?.area?.name ?? 'خارج المناطق المعرّفة',
    });
  }
  return a;
}

/**
 * Why a person should check this AI suggestion (research doc 4.6.2, NFR-10). The analysis is always
 * advisory; these are the cases where relying on it without a look would be risky.
 */
export function humanReviewReasons(
  a: { category: string; image_text_consistent: boolean | null | undefined; contains_people_or_faces: boolean | null | undefined; severity: string },
  confident: boolean, reporterCategoryId: number | null, suggestedCategoryId: number | null,
): string[] {
  const reasons: string[] = [];
  if (!confident) reasons.push('lowConfidence');
  if (a.category === NOT_A_PROBLEM) reasons.push('notAProblem');
  if (a.image_text_consistent === false) reasons.push('imageTextMismatch');
  if (a.contains_people_or_faces) reasons.push('containsPeople');
  if (a.severity === 'HIGH' || a.severity === 'CRITICAL') reasons.push('highSeverity');
  if (reporterCategoryId !== null && suggestedCategoryId !== null && reporterCategoryId !== suggestedCategoryId) reasons.push('differsFromReporter');
  return reasons;
}

/** Duplicate detection must never break report submission. */
async function detectDuplicatesSafely(reportId: number) {
  try {
    await detectDuplicates(reportId);
  } catch (err) {
    console.error('duplicate detection failed', reportId, err);
  }
}

const toJson = (v: unknown) => (v === undefined ? undefined : (JSON.parse(JSON.stringify(v)) as Prisma.InputJsonValue));

// ───────────────────────── Priority ─────────────────────────

export async function recomputePriority(reportId: number) {
  const r = await prisma.report.findUniqueOrThrow({
    where: { id: reportId },
    include: { category: true, area: true, _count: { select: { duplicates: true } } },
  });
  if (r.priorityOverride) return;
  const p = computePriority(
    {
      severity: r.severity,
      categoryWeight: r.category?.severityWeight ?? null,
      confirmations: r.confirmationsCount + r._count.duplicates,
      reportedAt: r.createdAt,
      areaType: r.area?.type ?? null,
    },
    await getSettings(),
  );
  await prisma.report.update({ where: { id: reportId }, data: { priorityScore: p.score, priorityLevel: p.level } });
}

// ───────────────────────── Nearby ─────────────────────────

/** Open reports near a point, newest first, with their distance (used to suggest "confirm instead of re-reporting"). */
export async function findNearbyOpen(lat: number, lng: number, opts: { radius?: number; days?: number; excludeId?: number } = {}) {
  const settings = await getSettings();
  const radius = opts.radius ?? settings['duplicates.radiusMeters'];
  const days = opts.days ?? settings['duplicates.windowDays'];
  const box = boundingBox(lat, lng, radius);
  const rows = await prisma.report.findMany({
    where: {
      status: { in: OPEN_STATUSES },
      createdAt: { gte: new Date(Date.now() - days * 86_400_000) },
      latitude: { gte: box.minLat, lte: box.maxLat },
      longitude: { gte: box.minLng, lte: box.maxLng },
      ...(opts.excludeId ? { id: { not: opts.excludeId } } : {}),
    },
    include: reportInclude,
    orderBy: { createdAt: 'desc' },
    take: 50,
  });
  return rows
    .map((r) => ({ report: r, distance: distanceMeters(lat, lng, Number(r.latitude), Number(r.longitude)) }))
    .filter((x) => x.distance <= radius)
    .sort((a, b) => a.distance - b.distance);
}

// ───────────────────────── Views ─────────────────────────

type FullReport = Prisma.ReportGetPayload<{ include: typeof reportInclude }>;

const imageUrls = (r: FullReport) => r.images.map((i) => ({ url: `/uploads/${i.path}`, thumbUrl: `/uploads/${i.thumbPath}`, width: i.width, height: i.height }));

/** What the reporter (and reviewers) see. */
export function ownerView(r: FullReport) {
  return {
    id: r.id,
    reference: r.reference,
    status: r.status,
    description: r.description,
    descriptionOrigin: r.descriptionOrigin,
    summary: r.summary,
    category: r.category,
    severity: r.severity,
    priorityScore: r.priorityScore,
    priorityLevel: r.priorityLevel,
    aiStatus: r.aiStatus,
    latitude: Number(r.latitude),
    longitude: Number(r.longitude),
    accuracyMeters: r.accuracyMeters,
    area: r.area,
    confirmationsCount: r.confirmationsCount,
    duplicateOfId: r.duplicateOfId,
    closeReason: r.closeReason,
    observedAt: r.observedAt,
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
    images: imageUrls(r),
    ...resolutionView(r),
  };
}

/** What anyone may see: no author, rounded position, images only when the AI saw no people. */
export function publicView(r: FullReport & { analyses?: { containsPeople: boolean | null }[] }) {
  const peopleSeen = r.analyses?.some((a) => a.containsPeople) ?? true;
  return {
    reference: r.reference,
    status: r.status,
    summary: r.summary ?? r.description.slice(0, 160),
    category: r.category,
    severity: r.severity,
    latitude: Number(r.publicLatitude),
    longitude: Number(r.publicLongitude),
    area: r.area ? { name: r.area.name, type: r.area.type } : null,
    confirmationsCount: r.confirmationsCount,
    observedAt: toHour(r.observedAt),
    createdAt: toHour(r.createdAt),
    images: peopleSeen ? [] : imageUrls(r),
    ...resolutionView(r, { publicView: true }),
  };
}
