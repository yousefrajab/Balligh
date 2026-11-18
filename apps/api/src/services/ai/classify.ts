/**
 * Report classification (docs/SPEC.md §6): photo(s) and/or description in, a structured suggestion out
 * (category, confidence, severity, summary, hazards). A reviewer confirms it before it becomes official.
 */
import { createPartFromBase64, ThinkingLevel, type Part } from '@google/genai';
import { z } from 'zod';
import { config } from '../../config.ts';
import type { AiMethod } from '../../generated/prisma/client.ts';
import { mockAnalysis } from './mock';
import { generate } from './gemini';

export type AnalysisCategory = { code: string; nameAr: string; nameEn: string; descriptionAr?: string | null };

export const analysisSchema = z.object({
  category: z.string(),
  confidence: z.number().min(0).max(1),
  severity: z.enum(['LOW', 'MEDIUM', 'HIGH', 'CRITICAL']),
  summary_ar: z.string().max(400),
  hazards: z.array(z.string()).max(8).default([]),
  keywords: z.array(z.string()).max(10).default([]),
  image_text_consistent: z.boolean().nullable().default(null),
  contains_people_or_faces: z.boolean().default(false),
});

export type Analysis = z.infer<typeof analysisSchema>;

export type AnalysisResult =
  | { ok: true; analysis: Analysis; model: string; latencyMs: number; raw: unknown }
  | { ok: false; error: string; model: string; latencyMs: number; raw?: unknown };

export type AnalyzeInput = {
  method: AiMethod;
  images: { data: Buffer; mimeType: string }[];
  description?: string;
  categories: AnalysisCategory[];
  model?: string;
  temperature?: number;
  /** "low" trades a little reasoning for much lower latency; experiments record which was used. */
  thinking?: 'default' | 'low';
};

export const NOT_A_PROBLEM = 'NOT_A_PROBLEM';

export function buildInstructions(categories: AnalysisCategory[], method: AiMethod) {
  const list = categories.map((c) => `- ${c.code}: ${c.nameAr} (${c.nameEn})${c.descriptionAr ? ` — ${c.descriptionAr}` : ''}`).join('\n');
  const sources =
    method === 'IMAGE' ? 'You receive ONLY the photo(s). There is no text description.'
      : method === 'TEXT' ? 'You receive ONLY the text description written by the reporter. There is no photo.'
        : 'You receive the photo(s) AND the text description written by the reporter. Use both; the photo is the stronger evidence.';
  return `You classify citizen reports about public-space problems in neighbourhoods and displacement camps (Arabic-speaking region).
${sources}

Choose exactly one category code from this list:
${list}
- ${NOT_A_PROBLEM}: the input shows no public problem (unrelated photo, selfie, spam).

Rules:
- "category" must be one of the codes above, nothing else.
- "confidence" is your probability (0..1) that the category is correct.
- "severity": LOW (nuisance), MEDIUM (needs attention soon), HIGH (health/safety risk), CRITICAL (immediate danger to life, e.g. exposed live wires, sewage near water source).
- "summary_ar": one neutral Arabic sentence (max 25 words) describing the problem as seen. Never include names, phone numbers or exact addresses.
- "hazards": short Arabic phrases for concrete risks (e.g. "خطر على الأطفال"), empty if none.
- "keywords": up to 6 short Arabic keywords useful for search.
- "image_text_consistent": true/false if both photo and text are given and they describe the same problem, otherwise null.
- "contains_people_or_faces": true if any recognisable person or face is visible in a photo.
Do not invent details that are not visible or written.`;
}

export const responseJsonSchema = (codes: string[]) => ({
  type: 'object',
  properties: {
    category: { type: 'string', enum: [...codes, NOT_A_PROBLEM] },
    confidence: { type: 'number', minimum: 0, maximum: 1 },
    severity: { type: 'string', enum: ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'] },
    summary_ar: { type: 'string' },
    hazards: { type: 'array', items: { type: 'string' } },
    keywords: { type: 'array', items: { type: 'string' } },
    image_text_consistent: { type: ['boolean', 'null'] },
    contains_people_or_faces: { type: 'boolean' },
  },
  required: ['category', 'confidence', 'severity', 'summary_ar', 'hazards', 'keywords', 'image_text_consistent', 'contains_people_or_faces'],
});

export async function analyze(input: AnalyzeInput): Promise<AnalysisResult> {
  const model = input.model ?? config.GEMINI_MODEL;
  const started = Date.now();
  if (config.AI_MODE === 'mock' || !config.GEMINI_API_KEY) {
    return { ok: true, analysis: mockAnalysis(input), model: `mock:${model}`, latencyMs: Date.now() - started, raw: { mock: true } };
  }

  const parts: Part[] = [];
  if (input.method !== 'TEXT') {
    for (const img of input.images) parts.push(createPartFromBase64(img.data.toString('base64'), img.mimeType));
  }
  if (input.method !== 'IMAGE' && input.description) parts.push({ text: `وصف المُبلّغ:\n${input.description}` });
  if (parts.length === 0) return { ok: false, error: 'nothing to analyse', model, latencyMs: 0 };

  const codes = input.categories.map((c) => c.code);
  let raw: unknown;
  try {
    const res = await generate({
        model,
        contents: [{ role: 'user', parts }],
        config: {
          systemInstruction: buildInstructions(input.categories, input.method),
          responseMimeType: 'application/json',
          responseJsonSchema: responseJsonSchema(codes),
          temperature: input.temperature ?? 0,
          ...(input.thinking === 'low' ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW }, httpOptions: { timeout: 30_000 } } : {}),
        },
      }, { exact: !!input.model && input.model !== config.GEMINI_MODEL });
    raw = res.text;
    const parsed = analysisSchema.safeParse(JSON.parse(res.text ?? ''));
    if (!parsed.success) return { ok: false, error: `invalid response: ${parsed.error.message.slice(0, 300)}`, model, latencyMs: Date.now() - started, raw };
    if (![...codes, NOT_A_PROBLEM].includes(parsed.data.category)) {
      return { ok: false, error: `unknown category ${parsed.data.category}`, model, latencyMs: Date.now() - started, raw };
    }
    return { ok: true, analysis: parsed.data, model: res.usedModel, latencyMs: Date.now() - started, raw: parsed.data };
  } catch (err) {
    const e = err as { status?: number; message?: string };
    return { ok: false, error: `${e.status ?? ''} ${String(e.message ?? err)}`.trim().slice(0, 3000), model, latencyMs: Date.now() - started, raw };
  }
}
