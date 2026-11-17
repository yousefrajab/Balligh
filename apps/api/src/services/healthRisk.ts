/**
 * Early warning for public health — before an outbreak, the place shows it: sewage in the open, water
 * that is unsafe or missing, standing water, waste, flies and rodents. When those reports pile up in one
 * camp or neighbourhood, the responsible team is told at once, with what to do.
 *
 * The method is deliberately simple and explainable (every number can be traced to reports), following
 * the WHO / Sphere WASH logic of "environmental risk factors", not a disease diagnosis:
 *
 *   1. Window: reports of the last 7 days in the area (rejected, duplicate and deleted ones excluded;
 *      problems already fixed count for 30 %).
 *   2. Each report adds   weight(category) × severity × (1 + 0.25 per confirmation, up to 4).
 *   3. Two hazards are recognised:
 *        WATERBORNE — diarrhoea, cholera, hepatitis A: sewage leaks, water supply problems, blocked drains
 *        VECTOR     — mosquitoes, flies, rodents: standing water, waste, pests
 *      Sewage AND a drinking-water problem in the same place multiply the score by 1.5 (contamination).
 *   4. Camps and displacement sites multiply it by 1.3 (crowding spreads disease faster).
 *   5. Levels: WATCH ≥ 3 · WARNING ≥ 6 · ALERT ≥ 12 (or ≥ 8 with three different risk signals).
 *   6. Trend: this week against the average week of the four before it ("rising" when it doubled).
 */
import { prisma } from '../db.ts';
import { Prisma } from '../generated/prisma/client.ts';
import { notify } from './notifications.ts';

export const WINDOW_DAYS = 7;
const BASELINE_WEEKS = 4;
const DAY = 86_400_000;

export const RISK_WEIGHTS: Record<string, number> = {
  SEWAGE_LEAK: 3, WATER_SUPPLY: 2, BLOCKED_DRAIN: 1.5, WATER_POOLING: 1.5, PEST: 1.5, WASTE: 1,
};
export const HAZARDS = {
  WATERBORNE: ['SEWAGE_LEAK', 'WATER_SUPPLY', 'BLOCKED_DRAIN', 'WATER_POOLING'],
  VECTOR: ['WATER_POOLING', 'WASTE', 'PEST'],
} as const;
export type Hazard = keyof typeof HAZARDS;
export type Level = 'WATCH' | 'WARNING' | 'ALERT';
const LEVEL_RANK: Record<Level | 'NONE', number> = { NONE: 0, WATCH: 1, WARNING: 2, ALERT: 3 };
const SEVERITY_FACTOR: Record<string, number> = { LOW: 0.5, MEDIUM: 1, HIGH: 1.5, CRITICAL: 2 };
const EXCLUDED = ['REJECTED', 'DUPLICATE'] as const;

type Row = { areaId: number | null; createdAt: Date; status: string; severity: string | null; confirmationsCount: number; category: { code: string } | null };

/** What one report adds to its area's score. */
export function reportWeight(r: Pick<Row, 'status' | 'severity' | 'confirmationsCount'> & { code: string }) {
  const base = RISK_WEIGHTS[r.code];
  if (!base) return 0;
  const severity = r.severity ? SEVERITY_FACTOR[r.severity] ?? 1 : 1;
  const confirmations = 1 + 0.25 * Math.min(r.confirmationsCount, 4);
  return base * severity * confirmations * (r.status === 'CLOSED' ? 0.3 : 1);
}

export type AreaRisk = {
  score: number;
  level: Level | null;
  hazards: Hazard[];
  signals: Record<string, number>;
  baseline: number;
  rising: boolean;
  combined: boolean;
};

/** The score of one area from its reports in the window (pure: tested on its own). */
export function assess(rows: { code: string; status: string; severity: string | null; confirmationsCount: number }[], areaType: string, baseline = 0): AreaRisk {
  const signals: Record<string, number> = {};
  let score = 0;
  for (const r of rows) {
    const w = reportWeight(r);
    if (!w) continue;
    score += w;
    signals[r.code] = (signals[r.code] ?? 0) + 1;
  }
  const combined = !!signals.SEWAGE_LEAK && !!signals.WATER_SUPPLY;
  if (combined) score *= 1.5;
  if (areaType === 'CAMP' || areaType === 'DISPLACEMENT_SITE') score *= 1.3;
  score = Math.round(score * 10) / 10;
  const kinds = Object.keys(signals).length;
  const level: Level | null = score >= 12 || (score >= 8 && kinds >= 3) ? 'ALERT' : score >= 6 ? 'WARNING' : score >= 3 ? 'WATCH' : null;
  const hazards = (Object.keys(HAZARDS) as Hazard[]).filter((h) => HAZARDS[h].some((c) => signals[c]));
  return { score, level, hazards, signals, baseline, rising: score >= 4 && score >= 2 * Math.max(baseline, 1), combined };
}

async function rowsSince(from: Date, areaIds?: number[]) {
  return prisma.report.findMany({
    where: {
      createdAt: { gte: from },
      status: { notIn: [...EXCLUDED] },
      areaId: areaIds ? { in: areaIds } : { not: null },
      category: { code: { in: Object.keys(RISK_WEIGHTS) } },
    },
    select: { areaId: true, createdAt: true, status: true, severity: true, confirmationsCount: true, category: { select: { code: true } } },
  }) as Promise<Row[]>;
}

export type AreaReport = AreaRisk & {
  area: { id: number; name: string; type: string; organization: string | null; polygon: unknown };
  /** Daily score for the last 14 days (oldest first), for the trend chart. */
  daily: number[];
};

/** Every area (or only `areaIds`) with its current risk, highest first. */
export async function areaRisks(areaIds?: number[], now = Date.now()): Promise<AreaReport[]> {
  const areas = await prisma.area.findMany({
    where: areaIds ? { id: { in: areaIds } } : {},
    select: { id: true, name: true, type: true, polygon: true, organization: { select: { name: true } } },
  });
  const since = new Date(now - (WINDOW_DAYS * (BASELINE_WEEKS + 1)) * DAY);
  const rows = await rowsSince(since, areas.map((a) => a.id));
  const windowStart = now - WINDOW_DAYS * DAY;
  return areas.map((a) => {
    const mine = rows.filter((r) => r.areaId === a.id && r.category).map((r) => ({ ...r, code: r.category!.code }));
    const current = mine.filter((r) => r.createdAt.getTime() >= windowStart);
    // The baseline: the average week of the four weeks before this one.
    let past = 0;
    for (let w = 1; w <= BASELINE_WEEKS; w++) {
      const lo = windowStart - w * WINDOW_DAYS * DAY; const hi = lo + WINDOW_DAYS * DAY;
      past += assess(mine.filter((r) => r.createdAt.getTime() >= lo && r.createdAt.getTime() < hi), a.type).score;
    }
    const daily = Array.from({ length: 14 }, (_, i) => {
      const lo = now - (14 - i) * DAY; const hi = lo + DAY;
      return Math.round(mine.filter((r) => r.createdAt.getTime() >= lo && r.createdAt.getTime() < hi).reduce((s, r) => s + reportWeight(r), 0) * 10) / 10;
    });
    return {
      ...assess(current, a.type, Math.round((past / BASELINE_WEEKS) * 10) / 10),
      area: { id: a.id, name: a.name, type: a.type, organization: a.organization?.name ?? null, polygon: a.polygon },
      daily,
    };
  }).sort((x, y) => y.score - x.score);
}

/** Who hears about an area: its organization's active team, and the system admins. */
async function recipients(areaId: number) {
  const area = await prisma.area.findUnique({ where: { id: areaId }, select: { organizationId: true } });
  const [members, admins] = await Promise.all([
    area?.organizationId
      ? prisma.organizationMember.findMany({ where: { organizationId: area.organizationId, status: 'ACTIVE', user: { status: 'ACTIVE' } }, select: { userId: true } })
      : Promise.resolve([]),
    prisma.user.findMany({ where: { role: 'ADMIN', status: 'ACTIVE' }, select: { id: true } }),
  ]);
  return [...new Set([...members.map((m) => m.userId), ...admins.map((u) => u.id)])];
}

/**
 * The periodic check: opens an alert when an area reaches WARNING, raises it (and tells the team again)
 * when it gets worse, follows it down quietly, and closes it once the area is back under WATCH.
 * Returns what changed, for the log and the tests.
 */
export async function runHealthCheck(now = Date.now()) {
  const risks = await areaRisks(undefined, now);
  const open = await prisma.healthAlert.findMany({ where: { resolvedAt: null } });
  const changes: { areaId: number; change: 'opened' | 'escalated' | 'updated' | 'resolved'; level: Level | null }[] = [];

  for (const r of risks) {
    const alert = open.find((a) => a.areaId === r.area.id);
    const data = { score: r.score, hazards: r.hazards as Prisma.InputJsonValue, signals: r.signals as Prisma.InputJsonValue };
    if (!alert) {
      if (!r.level || LEVEL_RANK[r.level] < LEVEL_RANK.WARNING) continue;
      const created = await prisma.healthAlert.create({ data: { areaId: r.area.id, level: r.level, peakLevel: r.level, ...data } });
      changes.push({ areaId: r.area.id, change: 'opened', level: r.level });
      await tell(created.id, r, false);
      continue;
    }
    if (!r.level) {
      await prisma.healthAlert.update({ where: { id: alert.id }, data: { ...data, resolvedAt: new Date(now) } });
      changes.push({ areaId: r.area.id, change: 'resolved', level: null });
      continue;
    }
    const worse = LEVEL_RANK[r.level] > LEVEL_RANK[alert.peakLevel as Level];
    await prisma.healthAlert.update({
      where: { id: alert.id },
      data: { ...data, level: r.level, ...(worse ? { peakLevel: r.level, acknowledgedAt: null, acknowledgedById: null } : {}) },
    });
    changes.push({ areaId: r.area.id, change: worse ? 'escalated' : 'updated', level: r.level });
    if (worse) await tell(alert.id, r, true);
  }
  return changes;
}

async function tell(alertId: number, r: AreaReport, escalated: boolean) {
  const data = {
    alertId, areaId: r.area.id, area: r.area.name, level: r.level, score: r.score, hazards: r.hazards, escalated,
    signals: Object.entries(r.signals).map(([code, n]) => `${code}:${n}`).join(','),
  };
  for (const id of await recipients(r.area.id)) await notify(id, 'health.alert', data);
}

let timer: NodeJS.Timeout | null = null;

/** Every 30 minutes on the server (and once shortly after start). Never in tests. */
export function startHealthChecks() {
  const run = () => runHealthCheck().then((c) => c.length && console.log(`[health] ${c.map((x) => `${x.areaId}:${x.change}`).join(' ')}`)).catch((e) => console.error('[health] check failed', e));
  setTimeout(run, 15_000);
  timer = setInterval(run, 30 * 60_000);
}

export function stopHealthChecks() {
  if (timer) clearInterval(timer);
}
