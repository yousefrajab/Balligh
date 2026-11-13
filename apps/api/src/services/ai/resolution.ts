/**
 * Before / after: when a team closes a report with photos of the fixed place, Gemini compares them with
 * the report's photos: same place? problem gone? It is a check that helps reviewers and readers trust the
 * closing, not proof; it is shown as such.
 */
import { createPartFromBase64, ThinkingLevel } from '@google/genai';
import { z } from 'zod';
import { config } from '../../config.ts';
import { gemini, withRetry } from './gemini';

export const resolutionSchema = z.object({
  same_place: z.boolean(),
  problem_resolved: z.boolean(),
  confidence: z.number().min(0).max(1),
  contains_people: z.boolean(),
  note_ar: z.string().max(400),
});
export type ResolutionCheck = { samePlace: boolean; resolved: boolean; confidence: number; containsPeople: boolean; note: string; model: string; at: string };

const INSTRUCTIONS = `You compare photos of a public-space problem in a neighbourhood or displacement camp.
The first group is BEFORE (when it was reported), the second group is AFTER (when the team says it was fixed).
Problem described in the report: {problem}

Answer:
- "same_place": true if the AFTER photos plausibly show the same place (same surroundings, landmarks, angle may differ).
- "problem_resolved": true if the problem visible BEFORE is no longer visible AFTER (e.g. waste removed, water drained, hole filled).
- "confidence": probability (0..1) that both answers are right.
- "contains_people": true if a recognisable person or face appears in the AFTER photos.
- "note_ar": one short Arabic sentence explaining what changed (or why you are unsure). No names.`;

export async function checkResolution(input: { before: Buffer[]; after: Buffer[]; problem: string }): Promise<ResolutionCheck | null> {
  const at = new Date().toISOString();
  if (config.AI_MODE === 'mock' || !config.GEMINI_API_KEY) {
    return { samePlace: true, resolved: true, confidence: 0.8, containsPeople: false, note: 'المكان نفسه، ولم تعد المشكلة ظاهرة في صور ما بعد المعالجة.', model: `mock:${config.GEMINI_MODEL}`, at };
  }
  const img = (b: Buffer) => createPartFromBase64(b.toString('base64'), 'image/jpeg');
  try {
    const res = await withRetry(() => gemini().models.generateContent({
      model: config.GEMINI_MODEL,
      contents: [{
        role: 'user',
        parts: [{ text: 'BEFORE:' }, ...input.before.slice(0, 3).map(img), { text: 'AFTER:' }, ...input.after.slice(0, 3).map(img)],
      }],
      config: {
        systemInstruction: INSTRUCTIONS.replace('{problem}', input.problem.slice(0, 600)),
        responseMimeType: 'application/json',
        responseJsonSchema: {
          type: 'object',
          properties: {
            same_place: { type: 'boolean' }, problem_resolved: { type: 'boolean' },
            confidence: { type: 'number', minimum: 0, maximum: 1 }, contains_people: { type: 'boolean' }, note_ar: { type: 'string' },
          },
          required: ['same_place', 'problem_resolved', 'confidence', 'contains_people', 'note_ar'],
        },
        temperature: 0,
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        httpOptions: { timeout: 90_000 },
      },
    }));
    const p = resolutionSchema.safeParse(JSON.parse(res.text ?? ''));
    if (!p.success) return null;
    return { samePlace: p.data.same_place, resolved: p.data.problem_resolved, confidence: p.data.confidence, containsPeople: p.data.contains_people, note: p.data.note_ar, model: config.GEMINI_MODEL, at };
  } catch (err) {
    console.warn('resolution check failed:', (err as Error).message?.slice(0, 200));
    return null;
  }
}
