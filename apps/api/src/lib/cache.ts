/**
 * A tiny in-memory cache for public, anonymous data (the map, headline numbers, public statistics).
 *
 * - Short lifetimes (seconds): a report verified a moment ago appears on the map a few seconds later.
 * - Single flight: when a hundred visitors ask for the same thing at once and it is not cached yet,
 *   the database is asked ONCE and all of them get that answer.
 * - Off in tests (they expect changes to show immediately), unless PUBLIC_CACHE=1 (the load test).
 */
const store = new Map<string, { until: number; value: Promise<unknown> }>();
const MAX_ENTRIES = 200;

const enabled = () => process.env.NODE_ENV !== 'test' || process.env.PUBLIC_CACHE === '1';

export async function cached<T>(key: string, ttlMs: number, load: () => Promise<T>): Promise<T> {
  if (!enabled()) return load();
  const now = Date.now();
  const hit = store.get(key);
  if (hit && hit.until > now) return hit.value as Promise<T>;
  const value = load();
  store.set(key, { until: now + ttlMs, value });
  // A failed load must not be served from the cache.
  value.catch(() => { if (store.get(key)?.value === value) store.delete(key); });
  if (store.size > MAX_ENTRIES) {
    for (const [k, v] of store) { if (v.until <= now || store.size > MAX_ENTRIES) store.delete(k); if (store.size <= MAX_ENTRIES) break; }
  }
  return value;
}

/** Forget everything (e.g. after a report changes what the public sees). */
export function clearCache(prefix = '') {
  for (const k of store.keys()) if (k.startsWith(prefix)) store.delete(k);
}

/**
 * The same, but keeps the ready JSON text: a big answer (the map: ~1000 reports) is turned into text once,
 * not once per visitor — that conversion was the last cost the load test showed.
 */
export const cachedJson = (key: string, ttlMs: number, load: () => Promise<unknown>) =>
  cached(key, ttlMs, async () => JSON.stringify(await load()));
