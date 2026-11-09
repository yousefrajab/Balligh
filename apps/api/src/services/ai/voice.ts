/**
 * Voice reporting: the reporter describes the problem by speaking (any Arabic dialect). Gemini writes
 * down what was said, then turns it into a clear report description, without adding facts and without
 * personal data (names, phone numbers). The audio itself is never stored.
 */
import { createPartFromBase64, ThinkingLevel } from '@google/genai';
import { z } from 'zod';
import { config } from '../../config.ts';
import type { AnalysisCategory } from './classify';
import { NOT_A_PROBLEM } from './classify';
import { gemini, withRetry } from './gemini';

export const voiceSchema = z.object({
  transcript: z.string().max(4000),
  description_ar: z.string().max(1500),
  category: z.string(),
  confidence: z.number().min(0).max(1),
  severity: z.enum(['LOW', 'MEDIUM', 'HIGH', 'CRITICAL']),
  removed_personal_data: z.boolean().default(false),
  is_report: z.boolean(),
});
export type VoiceDraft = z.infer<typeof voiceSchema>;

export type VoiceResult =
  | { ok: true; draft: VoiceDraft; model: string; latencyMs: number }
  | { ok: false; error: string; model: string; latencyMs: number };

export function voiceInstructions(categories: AnalysisCategory[], fromTranscript: boolean) {
  const list = categories.map((c) => `- ${c.code}: ${c.nameAr} (${c.nameEn})`).join('\n');
  const first = fromTranscript
    ? 'You receive the automatic transcript made by their phone\'s speech recognition; it may contain recognition mistakes, read it in context.\n\n1. "transcript": the transcript as received, with obvious recognition mistakes corrected.'
    : '1. "transcript": write down exactly what was said, in Arabic script, keeping the dialect words.';
  return `A resident of a neighbourhood or displacement camp described a public-space problem by voice
(waste, standing water, sewage, damaged walkway, electrical hazard…). They may speak any Arabic dialect, often Palestinian.

${first}
2. "description_ar": rewrite it as a clear report description in simple Arabic (1–4 sentences): what the problem is,
   where (as they said it), since when, and who is at risk. Keep every fact they gave and add NOTHING they did not say.
   Remove people's names, phone numbers and ID numbers; set "removed_personal_data" to true if you removed any.
3. "category": one code from the list below; "${NOT_A_PROBLEM}" if they did not describe a public problem.
   "confidence": probability (0..1) that the category is right.
4. "severity": LOW (nuisance), MEDIUM (needs attention soon), HIGH (health/safety risk), CRITICAL (immediate danger to life).
5. "is_report": false when the audio is silent, unclear, or not about a problem; then description_ar may be empty.

Category codes:
${list}`;
}

/** Mock (no key, tests): a fixed, plausible answer so the whole flow can be exercised offline. */
function mockVoice(started: number, transcript?: string): VoiceResult {
  return {
    ok: true, model: `mock:${config.GEMINI_MODEL}`, latencyMs: Date.now() - started,
    draft: {
      transcript: transcript?.trim() || 'في مي مجاري طافحة جنب الخيام من مبارح والريحة كتير قوية والولاد بيلعبوا حواليها',
      description_ar: 'مياه صرف صحي طافحة بجانب الخيام منذ أمس، والرائحة قوية جداً، والأطفال يلعبون حولها.',
      category: 'SEWAGE_LEAK', confidence: 0.86, severity: 'HIGH', removed_personal_data: false, is_report: true,
    },
  };
}

/**
 * From the phone's own speech recognition (`transcript`: a fast text request) or, where the browser has
 * none, from the recorded audio (slower: Gemini listens to it).
 */
export async function draftFromVoice(input: { audio?: Buffer; mimeType?: string; transcript?: string; categories: AnalysisCategory[] }): Promise<VoiceResult> {
  const started = Date.now();
  if (config.AI_MODE === 'mock' || !config.GEMINI_API_KEY) return mockVoice(started, input.transcript);
  const codes = input.categories.map((c) => c.code);
  const fromTranscript = !!input.transcript;
  const part = fromTranscript
    ? { text: `النص المنقول آلياً من الرسالة الصوتية:\n${input.transcript}` }
    : createPartFromBase64(input.audio!.toString('base64'), input.mimeType ?? 'audio/wav');
  try {
    const res = await withRetry(() => gemini().models.generateContent({
      model: config.GEMINI_MODEL,
      contents: [{ role: 'user', parts: [part] }],
      config: {
        systemInstruction: voiceInstructions(input.categories, fromTranscript),
        // Listening to audio is far slower than reading text on the free tier (measured 100–150 s).
        httpOptions: { timeout: fromTranscript ? 45_000 : 170_000 },
        responseMimeType: 'application/json',
        responseJsonSchema: {
          type: 'object',
          properties: {
            transcript: { type: 'string' },
            description_ar: { type: 'string' },
            category: { type: 'string', enum: [...codes, NOT_A_PROBLEM] },
            confidence: { type: 'number', minimum: 0, maximum: 1 },
            severity: { type: 'string', enum: ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'] },
            removed_personal_data: { type: 'boolean' },
            is_report: { type: 'boolean' },
          },
          required: ['transcript', 'description_ar', 'category', 'confidence', 'severity', 'removed_personal_data', 'is_report'],
        },
        temperature: 0.2,
        // The reporter is waiting: rewriting a transcript needs no deep reasoning (minimal thinking is fastest).
        thinkingConfig: { thinkingLevel: fromTranscript ? ThinkingLevel.MINIMAL : ThinkingLevel.LOW },
      },
    }));
    const parsed = voiceSchema.safeParse(JSON.parse(res.text ?? ''));
    if (!parsed.success || ![...codes, NOT_A_PROBLEM].includes(parsed.data.category)) {
      return { ok: false, error: 'invalid response', model: config.GEMINI_MODEL, latencyMs: Date.now() - started };
    }
    return { ok: true, draft: parsed.data, model: config.GEMINI_MODEL, latencyMs: Date.now() - started };
  } catch (err) {
    const e = err as { status?: number; message?: string };
    return { ok: false, error: `${e.status ?? ''} ${String(e.message ?? err)}`.trim().slice(0, 300), model: config.GEMINI_MODEL, latencyMs: Date.now() - started };
  }
}
