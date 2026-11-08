/** Image-first reporting: a draft report from the photos, before the reporter submits. */
import { createPartFromBase64, ThinkingLevel } from '@google/genai';
import { z } from 'zod';
import { config } from '../../config.ts';
import type { } from '../../generated/prisma/client.ts';
import { AnalysisCategory, NOT_A_PROBLEM } from './classify';
import { mockAnalysis } from './mock';
import { withRetry, gemini } from './gemini';

export const draftSchema = z.object({
  category: z.string(),
  confidence: z.number().min(0).max(1),
  severity: z.enum(['LOW', 'MEDIUM', 'HIGH', 'CRITICAL']),
  description_ar: z.string().max(600),
  hazards: z.array(z.string()).max(6).default([]),
  contains_people_or_faces: z.boolean().default(false),
  follow_up_questions: z.array(z.string()).max(3).default([]),
});

export type ReportDraft = z.infer<typeof draftSchema>;

export type DraftResult =
  | { ok: true; draft: ReportDraft; model: string; latencyMs: number }
  | { ok: false; error: string; model: string; latencyMs: number };

export function draftInstructions(categories: AnalysisCategory[]) {
  const list = categories.map((c) => `- ${c.code}: ${c.nameAr} (${c.nameEn})${c.descriptionAr ? ` — ${c.descriptionAr}` : ''}`).join('\n');
  return `A resident photographed a public-space problem in a neighbourhood or displacement camp and is about to report it.
From the photo(s) only, prepare a draft report they will check and edit before sending.

Category codes:
${list}
- ${NOT_A_PROBLEM}: no public problem is visible (selfie, unrelated or unclear photo).

Rules:
- "description_ar": 1–2 plain Arabic sentences (15–40 words) describing only what is visible: the problem, its size, where in the frame (next to tents, on the road…). No guesses about time, cause or people. No names.
- "follow_up_questions": up to 3 short Arabic questions about facts the photo cannot show and that help responders (since when? is there a smell? are children or a water source nearby? does it block passage?). Do not ask for personal data.
- "severity": LOW (nuisance), MEDIUM (needs attention soon), HIGH (health/safety risk), CRITICAL (immediate danger to life).
- "confidence": probability (0..1) that the category is right.
- "hazards": short Arabic phrases for concrete visible risks, empty if none.
- "contains_people_or_faces": true if any recognisable person or face is visible.`;
}

export async function draftFromPhotos(input: { images: { data: Buffer; mimeType: string }[]; categories: AnalysisCategory[] }): Promise<DraftResult> {
  const started = Date.now();
  if (config.AI_MODE === 'mock' || !config.GEMINI_API_KEY) {
    const a = mockAnalysis({ method: 'IMAGE', images: input.images, categories: input.categories });
    const name = input.categories.find((c) => c.code === a.category)?.nameAr ?? 'مشكلة';
    return {
      ok: true, model: `mock:${config.GEMINI_MODEL}`, latencyMs: Date.now() - started,
      draft: {
        category: a.category, confidence: a.confidence, severity: a.severity, hazards: a.hazards,
        description_ar: `${name} ظاهرة في الصورة.`, contains_people_or_faces: false,
        follow_up_questions: ['منذ متى لاحظت المشكلة؟', 'هل تشكّل خطراً على الأطفال أو المارّة؟'],
      },
    };
  }
  const codes = input.categories.map((c) => c.code);
  try {
    const res = await withRetry(() => gemini().models.generateContent({
      model: config.GEMINI_MODEL,
      contents: [{ role: 'user', parts: input.images.map((i) => createPartFromBase64(i.data.toString('base64'), i.mimeType)) }],
      config: {
        systemInstruction: draftInstructions(input.categories),
        responseMimeType: 'application/json',
        responseJsonSchema: {
          type: 'object',
          properties: {
            category: { type: 'string', enum: [...codes, NOT_A_PROBLEM] },
            confidence: { type: 'number', minimum: 0, maximum: 1 },
            severity: { type: 'string', enum: ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'] },
            description_ar: { type: 'string' },
            hazards: { type: 'array', items: { type: 'string' } },
            contains_people_or_faces: { type: 'boolean' },
            follow_up_questions: { type: 'array', items: { type: 'string' } },
          },
          required: ['category', 'confidence', 'severity', 'description_ar', 'hazards', 'contains_people_or_faces', 'follow_up_questions'],
        },
        temperature: 0.2,
        // Interactive: the reporter is waiting. On an ambiguous photo default thinking took 83 s, low 9 s.
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      },
    }));
    const parsed = draftSchema.safeParse(JSON.parse(res.text ?? ''));
    if (!parsed.success || ![...codes, NOT_A_PROBLEM].includes(parsed.data.category)) {
      return { ok: false, error: 'invalid response', model: config.GEMINI_MODEL, latencyMs: Date.now() - started };
    }
    return { ok: true, draft: parsed.data, model: config.GEMINI_MODEL, latencyMs: Date.now() - started };
  } catch (err) {
    const e = err as { status?: number; message?: string };
    return { ok: false, error: `${e.status ?? ''} ${String(e.message ?? err)}`.trim().slice(0, 300), model: config.GEMINI_MODEL, latencyMs: Date.now() - started };
  }
}
