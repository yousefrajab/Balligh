import { prisma } from '../db.ts';
import { textSimilarity } from './ai.ts';
import { hashSimilarity } from './images.ts';
import { findNearbyOpen } from './reports.ts';
import { getSettings } from './settings.ts';

/**
 * Duplicate detection (docs/SPEC.md §7).
 * For a report we look at open reports within the radius and time window and score each pair on
 * distance, time, category, text and image. Pairs above the threshold become "candidates" for a reviewer
 * to decide on. Nothing is ever merged automatically.
 */

export type PairScores = { distance: number; time: number; category: number; text: number | null; image: number | null };
type Weights = { distance: number; time: number; category: number; text: number; image: number };

/**
 * Weighted total, 0..1. A missing signal (no text score, no image hashes) is left out and the
 * remaining weights are scaled up, so a pair is not punished for data we simply do not have.
 */
export function combineScores(s: PairScores, w: Weights) {
  const parts: [number, number][] = [[s.distance, w.distance], [s.time, w.time], [s.category, w.category]];
  if (s.text !== null) parts.push([s.text, w.text]);
  if (s.image !== null) parts.push([s.image, w.image]);
  const weight = parts.reduce((a, [, x]) => a + x, 0);
  return weight ? parts.reduce((a, [v, x]) => a + v * x, 0) / weight : 0;
}

const round = (n: number) => Math.round(n * 1000) / 1000;

/** Finds, scores and stores duplicate candidates for one report. Returns the stored candidates. */
export async function detectDuplicates(reportId: number) {
  const settings = await getSettings();
  const radius = settings['duplicates.radiusMeters'];
  const days = settings['duplicates.windowDays'];
  const weights = settings['duplicates.weights'];
  const threshold = settings['duplicates.threshold'];

  const report = await prisma.report.findUniqueOrThrow({ where: { id: reportId }, include: { images: true } });
  if (report.status === 'DUPLICATE' || report.status === 'REJECTED') return [];
  const nearby = (await findNearbyOpen(Number(report.latitude), Number(report.longitude), { radius, days, excludeId: reportId }))
    .filter(({ report: r }) => r.status !== 'DUPLICATE');

  // Cheap signals for every neighbour first.
  const scored = nearby.map(({ report: other, distance }) => {
    const hours = Math.abs(report.createdAt.getTime() - other.createdAt.getTime()) / 3_600_000;
    const hashesA = report.images.map((i) => i.phash).filter((h): h is string => !!h);
    const hashesB = other.images.map((i) => i.phash).filter((h): h is string => !!h);
    let image: number | null = null;
    for (const a of hashesA) for (const b of hashesB) image = Math.max(image ?? 0, hashSimilarity(a, b));
    const scores: PairScores = {
      distance: Math.max(0, 1 - distance / radius),
      time: Math.max(0, 1 - hours / 24 / days),
      category: report.categoryId !== null && report.categoryId === other.categoryId ? 1 : 0,
      text: null,
      image,
    };
    return { other, distance, hours, scores, total: combineScores(scores, weights) };
  });

  // The semantic text check is the expensive one: only for the most likely few.
  const top = scored.sort((a, b) => b.total - a.total).slice(0, 3);
  if (top.length) {
    const { scores } = await textSimilarity(report.description, top.map((t) => t.other.description));
    top.forEach((t, i) => {
      t.scores.text = scores[i];
      t.total = combineScores(t.scores, weights);
    });
  }

  const stored = [];
  for (const t of scored) {
    // One row per pair: the newer report points at the older one (the likely original).
    const [newer, older] = report.createdAt >= t.other.createdAt ? [report.id, t.other.id] : [t.other.id, report.id];
    const existing = await prisma.duplicateCandidate.findUnique({ where: { reportId_matchId: { reportId: newer, matchId: older } } });
    if (existing && existing.decision !== 'PENDING') continue; // a reviewer already decided
    const data = {
      distanceMeters: round(t.distance), hoursApart: round(t.hours), categoryScore: t.scores.category,
      textScore: t.scores.text === null ? null : round(t.scores.text), imageScore: t.scores.image === null ? null : round(t.scores.image),
      totalScore: round(t.total),
    };
    if (t.total < threshold) {
      if (existing) await prisma.duplicateCandidate.delete({ where: { id: existing.id } });
      continue;
    }
    stored.push(existing
      ? await prisma.duplicateCandidate.update({ where: { id: existing.id }, data })
      : await prisma.duplicateCandidate.create({ data: { reportId: newer, matchId: older, ...data } }));
  }
  return stored;
}
