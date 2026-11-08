/** Text similarity for duplicate detection: Gemini when available, Arabic word overlap otherwise. */
import { z } from 'zod';
import { config } from '../../config.ts';
import type { } from '../../generated/prisma/client.ts';
import { withRetry, gemini } from './gemini';

/** Light Arabic normalisation: no diacritics/tatweel, unified alef/yaa/taa marbuta. */
export function normalizeArabic(s: string) {
  return s
    .replace(/[ً-ْـ]/g, '')
    .replace(/[إأآ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه')
    .toLowerCase();
}

export const STOP_WORDS = new Set(['في', 'من', 'على', 'الى', 'عن', 'مع', 'هذا', 'هذه', 'منذ', 'عند', 'و', 'او', 'ان', 'التي', 'الذي', 'جدا', 'كبير', 'كبيره']);

export function tokens(s: string) {
  return new Set(
    normalizeArabic(s).split(/[^\p{L}\p{N}]+/u)
      .map((w) => w.replace(/^(وال|بال|فال|كال|ال|و)(?=\p{L}{3,})/u, ''))
      .filter((w) => w.length > 1 && !STOP_WORDS.has(w)),
  );
}

/** Word-overlap (Jaccard) similarity, 0..1. The offline fallback for semantic similarity. */
export function lexicalSimilarity(a: string, b: string) {
  const A = tokens(a);
  const B = tokens(b);
  if (!A.size || !B.size) return 0;
  let common = 0;
  for (const w of A) if (B.has(w)) common++;
  return common / (A.size + B.size - common);
}

/**
 * How likely each of `others` describes the same problem as `text` (0..1), judged by Gemini.
 * Mock mode, or any failure, falls back to word overlap so detection never blocks on the network.
 */
export async function textSimilarity(text: string, others: string[]): Promise<{ scores: number[]; source: 'gemini' | 'lexical' }> {
  const lexical = () => ({ scores: others.map((o) => lexicalSimilarity(text, o)), source: 'lexical' as const });
  if (!others.length || config.AI_MODE === 'mock' || !config.GEMINI_API_KEY) return lexical();
  try {
    const list = others.map((o, i) => `${i + 1}. ${o}`).join('\n');
    const res = await withRetry(() =>
      gemini().models.generateContent({
        model: config.GEMINI_MODEL,
        contents: [{ role: 'user', parts: [{ text: `البلاغ الجديد:\n${text}\n\nبلاغات قريبة:\n${list}` }] }],
        config: {
          systemInstruction: 'For each nearby report, give the probability (0..1) that it describes the SAME physical problem as the new report (same thing, same place), not merely the same type of problem. Answer in the same order.',
          responseMimeType: 'application/json',
          responseJsonSchema: { type: 'object', properties: { scores: { type: 'array', items: { type: 'number', minimum: 0, maximum: 1 } } }, required: ['scores'] },
          temperature: 0,
        },
      }),
    );
    const parsed = z.object({ scores: z.array(z.number().min(0).max(1)) }).safeParse(JSON.parse(res.text ?? ''));
    if (!parsed.success || parsed.data.scores.length !== others.length) return lexical();
    return { scores: parsed.data.scores, source: 'gemini' };
  } catch {
    return lexical();
  }
}

// ───────────────────────── Conversation help for reviewers ─────────────────────────
