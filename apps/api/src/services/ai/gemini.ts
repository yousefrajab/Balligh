/** The Gemini client: one shared instance, retries on rate limits and server errors, JSON answers. */
import { GoogleGenAI, ThinkingLevel } from '@google/genai';
import { config } from '../../config.ts';
import type { } from '../../generated/prisma/client.ts';

export let client: GoogleGenAI | null = null;

export const gemini = () => (client ??= new GoogleGenAI({ apiKey: config.GEMINI_API_KEY, httpOptions: { timeout: 45_000 } }));

/** Retries rate limits and temporary server errors with backoff (429 / 5xx), up to 3 attempts. */
export async function withRetry<T>(fn: () => Promise<T>, attempts = 3): Promise<T> {
  for (let i = 1; ; i++) {
    try {
      return await fn();
    } catch (err) {
      const status = (err as { status?: number }).status ?? 0;
      if (i >= attempts || !(status === 429 || status >= 500)) throw err;
      await new Promise((r) => setTimeout(r, 1000 * 2 ** i));
    }
  }
}

// ───────────────────────── Model fallback ─────────────────────────

type Params = Parameters<GoogleGenAI['models']['generateContent']>[0];
type Response = Awaited<ReturnType<GoogleGenAI['models']['generateContent']>>;

/** A model that ran out of quota (or does not exist) is skipped until this time (ms). */
const cooldown = new Map<string, number>();
export const modelCooldowns = cooldown; // for the tests and the admin settings page

/** Google's suggested wait ("46230s") from a 429, if it gave one. */
function retryDelayMs(err: unknown) {
  const m = /"retryDelay":\s*"(\d+(?:\.\d+)?)s"/.exec(String((err as { message?: string }).message ?? ''));
  return m ? Number(m[1]) * 1000 : null;
}

/** The models to try, in order: the one asked for, then the fallbacks (GEMINI_FALLBACK_MODELS). */
export function modelChain(first = config.GEMINI_MODEL, now = Date.now()) {
  const all = [...new Set([first, ...config.GEMINI_FALLBACK_MODELS.split(',').map((m) => m.trim()).filter(Boolean)])];
  const ready = all.filter((m) => (cooldown.get(m) ?? 0) <= now);
  return ready.length ? ready : all; // all resting: try anyway rather than fail without asking
}

/**
 * generateContent with a safety net. The free tier gives a model only a few requests a day (20 for
 * gemini-3.5-flash): when one runs out (429) or is down (5xx after retries) or gone (404), the next
 * model answers, and the tired one rests until Google says its quota is back. `exact` (research
 * experiments comparing models) never switches. The answer says which model actually replied.
 */
export async function generate(params: Omit<Params, 'model'> & { model?: string }, opts: { exact?: boolean } = {}): Promise<Response & { usedModel: string }> {
  const chain = opts.exact ? [params.model ?? config.GEMINI_MODEL] : modelChain(params.model);
  let last: unknown;
  for (const model of chain) {
    try {
      // A rate limit inside a minute is worth one short wait; an exhausted daily quota is not.
      const res = await withRetry(() => gemini().models.generateContent({ ...params, model }), 2);
      return Object.assign(res, { usedModel: model });
    } catch (err) {
      last = err;
      const status = (err as { status?: number }).status ?? 0;
      // No answer in time (the free tier slows down at busy hours) or the connection dropped: as good as down.
      const timedOut = !status && /abort|timed? ?out|ETIMEDOUT|ECONNRESET|fetch failed|socket hang up/i.test(`${(err as Error).name} ${(err as Error).message}`);
      if (timedOut) cooldown.set(model, Date.now() + 5 * 60_000);
      else if (status === 429) cooldown.set(model, Date.now() + (retryDelayMs(err) ?? 60_000));
      else if (status === 404) cooldown.set(model, Date.now() + 24 * 3_600_000);
      else if (status >= 500) cooldown.set(model, Date.now() + 2 * 60_000);
      else throw err; // a real error in the request: another model would fail the same way
      console.warn(`[ai] ${model} unavailable (${timedOut ? 'too slow' : status}); ${chain.at(-1) === model ? 'no model left' : 'trying the next model'}`);
    }
  }
  throw last;
}

// ───────────────────────── Mock (no network) ─────────────────────────

export async function geminiJson<T>(system: string, user: string, schema: object, parse: (v: unknown) => T): Promise<{ value: T; model: string } | null> {
  if (config.AI_MODE === 'mock' || !config.GEMINI_API_KEY) return null;
  try {
    const res = await generate({
      contents: [{ role: 'user', parts: [{ text: user }] }],
      // Someone is waiting for this answer: low thinking keeps it to seconds (default thinking measured 9 s vs 83 s on a photo draft).
      config: { systemInstruction: system, responseMimeType: 'application/json', responseJsonSchema: schema, temperature: 0.3, thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } },
    });
    return { value: parse(JSON.parse(res.text ?? '')), model: res.usedModel };
  } catch (err) {
    console.error('gemini chat helper failed', err);
    return null;
  }
}
