import { priorityLevel, SEVERITY_SCORE, type PriorityLevel, type Severity } from '@balligh/shared';
import type { Settings } from './settings.ts';

/**
 * Follow-up priority, 0..100 (docs/SPEC.md §8):
 *   weights.severity × severity + weights.category × category weight + weights.confirmations × confirmations
 *   + weights.recency × recency + weights.location × location sensitivity
 * Each factor is 0..1. The result is an aid for reviewers, who can override it.
 */
export type PriorityInput = {
  severity: Severity | null;
  categoryWeight: number | null;    // categories.severityWeight (0..1)
  confirmations: number;            // confirmations + linked duplicates
  reportedAt: Date;
  areaType: 'NEIGHBORHOOD' | 'CAMP' | 'DISPLACEMENT_SITE' | null;
  now?: Date;
};

export type PriorityBreakdown = {
  score: number;
  level: PriorityLevel;
  factors: { severity: number; category: number; confirmations: number; recency: number; location: number };
};

export function computePriority(input: PriorityInput, settings: Pick<Settings, 'priority.weights' | 'priority.recencyDays'>): PriorityBreakdown {
  const w = settings['priority.weights'];
  const now = input.now ?? new Date();
  const ageDays = Math.max(0, (now.getTime() - input.reportedAt.getTime()) / 86_400_000);

  const factors = {
    severity: input.severity ? SEVERITY_SCORE[input.severity] : 0.5,
    category: clamp(input.categoryWeight ?? 0.5),
    confirmations: clamp(input.confirmations / 10),
    recency: clamp(1 - ageDays / settings['priority.recencyDays']),
    location: input.areaType === 'CAMP' || input.areaType === 'DISPLACEMENT_SITE' ? 1 : 0.5,
  };
  const total = w.severity + w.category + w.confirmations + w.recency + w.location || 1;
  const raw =
    w.severity * factors.severity + w.category * factors.category + w.confirmations * factors.confirmations +
    w.recency * factors.recency + w.location * factors.location;
  const score = Math.round((raw / total) * 100);
  return { score, level: priorityLevel(score), factors };
}

const clamp = (v: number) => Math.min(1, Math.max(0, v));
