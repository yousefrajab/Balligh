import { prisma } from '../db.ts';
import type { Prisma } from '../generated/prisma/client.ts';

/** Admin-tunable settings (docs/SPEC.md §7–§9). Stored in the `settings` table; these are the defaults. */
export const DEFAULT_SETTINGS = {
  'duplicates.radiusMeters': 150,
  'duplicates.windowDays': 14,
  'duplicates.threshold': 0.65,
  'duplicates.weights': { distance: 0.35, time: 0.15, category: 0.2, text: 0.2, image: 0.1 },
  'priority.weights': { severity: 40, category: 20, confirmations: 15, recency: 15, location: 10 },
  'priority.recencyDays': 30,
  'privacy.publicRoundingMeters': 100,
  /**
   * Inside camps and displacement sites, where tents stand a few metres apart, a 100 m cell can still
   * point at a handful of families: the public position there uses this coarser grid.
   */
  'privacy.campRoundingMeters': 250,
  /**
   * Minutes before a verified report appears on the public map. 0 = at once (the default: verified
   * means public). A site where showing "someone is here right now" is dangerous can raise it in the
   * admin settings.
   */
  'privacy.publicDelayMinutes': 0,
  'reports.maxPerHour': 10,
  /** Visitors may report without an account (research doc FR-03); limited per network address. */
  'reports.allowGuests': true,
  /** Below this confidence the AI category is not pre-filled for the reviewer. */
  'ai.minConfidence': 0.5,
  /** Requests per minute the research runner may send (Gemini free tier: 5). Raise it on a paid key. */
  'experiments.requestsPerMinute': 5,
};
export type Settings = typeof DEFAULT_SETTINGS;
export type SettingKey = keyof Settings;

let cache: { at: number; values: Settings } | null = null;

/** All settings, merged over the defaults, cached for 30 s. */
export async function getSettings(): Promise<Settings> {
  if (cache && Date.now() - cache.at < 30_000) return cache.values;
  const rows = await prisma.setting.findMany();
  const values = { ...DEFAULT_SETTINGS } as Record<string, unknown>;
  for (const r of rows) if (r.key in DEFAULT_SETTINGS) values[r.key] = r.value;
  cache = { at: Date.now(), values: values as Settings };
  return cache.values;
}

export async function setSetting<K extends SettingKey>(key: K, value: Settings[K]) {
  await prisma.setting.upsert({
    where: { key },
    update: { value: value as Prisma.InputJsonValue },
    create: { key, value: value as Prisma.InputJsonValue },
  });
  cache = null;
}

export function clearSettingsCache() {
  cache = null;
}
