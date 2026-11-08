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

// ───────────────────────── Mock (no network) ─────────────────────────

export async function geminiJson<T>(system: string, user: string, schema: object, parse: (v: unknown) => T): Promise<{ value: T; model: string } | null> {
  if (config.AI_MODE === 'mock' || !config.GEMINI_API_KEY) return null;
  try {
    const res = await withRetry(() => gemini().models.generateContent({
      model: config.GEMINI_MODEL,
      contents: [{ role: 'user', parts: [{ text: user }] }],
      // Someone is waiting for this answer: low thinking keeps it to seconds (default thinking measured 9 s vs 83 s on a photo draft).
      config: { systemInstruction: system, responseMimeType: 'application/json', responseJsonSchema: schema, temperature: 0.3, thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } },
    }));
    return { value: parse(JSON.parse(res.text ?? '')), model: config.GEMINI_MODEL };
  } catch (err) {
    console.error('gemini chat helper failed', err);
    return null;
  }
}
