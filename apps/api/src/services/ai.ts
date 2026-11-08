import { createPartFromBase64, GoogleGenAI, ThinkingLevel, type Part } from '@google/genai';
import { z } from 'zod';
import { config } from '../config.ts';
import type { AiMethod } from '../generated/prisma/client.ts';

/**
 * Report analysis with Gemini (docs/SPEC.md §6).
 * The model gets the photo(s) and/or the description plus fixed instructions, and must answer with JSON that
 * matches `analysisSchema`. The answer is a suggestion: a reviewer confirms it before it becomes official.
 */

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

function buildInstructions(categories: AnalysisCategory[], method: AiMethod) {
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

const responseJsonSchema = (codes: string[]) => ({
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

let client: GoogleGenAI | null = null;
const gemini = () => (client ??= new GoogleGenAI({ apiKey: config.GEMINI_API_KEY, httpOptions: { timeout: 45_000 } }));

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
    const res = await withRetry(() =>
      gemini().models.generateContent({
        model,
        contents: [{ role: 'user', parts }],
        config: {
          systemInstruction: buildInstructions(input.categories, input.method),
          responseMimeType: 'application/json',
          responseJsonSchema: responseJsonSchema(codes),
          temperature: input.temperature ?? 0,
          ...(input.thinking === 'low' ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } } : {}),
        },
      }),
    );
    raw = res.text;
    const parsed = analysisSchema.safeParse(JSON.parse(res.text ?? ''));
    if (!parsed.success) return { ok: false, error: `invalid response: ${parsed.error.message.slice(0, 300)}`, model, latencyMs: Date.now() - started, raw };
    if (![...codes, NOT_A_PROBLEM].includes(parsed.data.category)) {
      return { ok: false, error: `unknown category ${parsed.data.category}`, model, latencyMs: Date.now() - started, raw };
    }
    return { ok: true, analysis: parsed.data, model, latencyMs: Date.now() - started, raw: parsed.data };
  } catch (err) {
    const e = err as { status?: number; message?: string };
    return { ok: false, error: `${e.status ?? ''} ${String(e.message ?? err)}`.trim().slice(0, 3000), model, latencyMs: Date.now() - started, raw };
  }
}

/** Retries rate limits and temporary server errors with backoff (429 / 5xx), up to 3 attempts. */
async function withRetry<T>(fn: () => Promise<T>, attempts = 3): Promise<T> {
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

/** Arabic keywords per default category, for the offline mock. */
const MOCK_KEYWORDS: Record<string, string[]> = {
  WASTE: ['نفايات', 'قمامة', 'زبالة', 'أكياس', 'مخلفات'],
  WATER_POOLING: ['تجمع', 'تجمّع', 'بركة', 'مياه أمطار', 'مستنقع', 'غرق'],
  BLOCKED_DRAIN: ['مصرف', 'مصارف', 'منهل', 'انسداد', 'مسدود', 'بالوعة'],
  SEWAGE_LEAK: ['صرف صحي', 'مجاري', 'عادمة', 'رائحة كريهة'],
  DAMAGED_WALKWAY: ['حفرة', 'حفر', 'رصيف', 'ممر', 'طريق مكسور', 'متضرر'],
  ELECTRICAL_HAZARD: ['كهرباء', 'أسلاك', 'سلك', 'عمود كهرباء', 'صعقة'],
  WATER_SUPPLY: ['خزان', 'مياه الشرب', 'حنفية', 'انقطاع المياه'],
  PEST: ['فئران', 'جرذان', 'حشرات', 'بعوض', 'ذباب', 'صراصير'],
};

/** Deterministic stand-in for Gemini: keyword matching on the description, a stable guess from image bytes otherwise. */
export function mockAnalysis(input: AnalyzeInput): Analysis {
  const codes = input.categories.map((c) => c.code);
  const text = input.method === 'IMAGE' ? '' : (input.description ?? '');
  let category = codes.includes('OTHER') ? 'OTHER' : codes[0] ?? NOT_A_PROBLEM;
  let confidence = 0.4;

  const hit = Object.entries(MOCK_KEYWORDS).find(([code, words]) => codes.includes(code) && words.some((w) => text.includes(w)));
  if (hit) {
    category = hit[0];
    confidence = 0.86;
  } else if (input.images.length && input.method !== 'TEXT') {
    const sum = input.images[0].data.subarray(0, 4096).reduce((a, b) => a + b, 0);
    category = codes[sum % codes.length] ?? category;
    confidence = 0.55;
  }

  const severity = category === 'ELECTRICAL_HAZARD' || category === 'SEWAGE_LEAK' ? 'HIGH' : /أطفال|خطر|خطير/.test(text) ? 'HIGH' : 'MEDIUM';
  const name = input.categories.find((c) => c.code === category)?.nameAr ?? 'مشكلة';
  return {
    category,
    confidence,
    severity,
    summary_ar: `${name}${text ? `: ${text.trim().split(/\s+/).slice(0, 18).join(' ')}` : ' ظاهرة في الصورة.'}`,
    hazards: /أطفال/.test(text) ? ['خطر على الأطفال'] : [],
    keywords: [name],
    image_text_consistent: input.method === 'IMAGE_TEXT' ? true : null,
    contains_people_or_faces: false,
  };
}

// ───────────────────────── Text similarity (duplicate detection) ─────────────────────────

/** Light Arabic normalisation: no diacritics/tatweel, unified alef/yaa/taa marbuta. */
export function normalizeArabic(s: string) {
  return s
    .replace(/[ً-ْـ]/g, '')
    .replace(/[إأآ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه')
    .toLowerCase();
}

const STOP_WORDS = new Set(['في', 'من', 'على', 'الى', 'عن', 'مع', 'هذا', 'هذه', 'منذ', 'عند', 'و', 'او', 'ان', 'التي', 'الذي', 'جدا', 'كبير', 'كبيره']);

function tokens(s: string) {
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

export type ChatContext = {
  team: string;
  report: { reference: string; status: string; category: string | null; summary: string | null; description: string; area: string | null };
  messages: { side: 'REPORTER' | 'STAFF' | 'SYSTEM'; body: string }[];
};

const STATUS_AR: Record<string, string> = {
  NEW: 'جديد', UNDER_REVIEW: 'قيد المراجعة', VERIFIED: 'موثّق', CLOSED: 'مغلق', REJECTED: 'مرفوض', DUPLICATE: 'مكرر',
};

function chatTranscript(ctx: ChatContext) {
  const who = { REPORTER: 'المُبلّغ', STAFF: 'الفريق', SYSTEM: 'النظام' } as const;
  return [
    `البلاغ ${ctx.report.reference} · الحالة: ${STATUS_AR[ctx.report.status] ?? ctx.report.status} · الفئة: ${ctx.report.category ?? 'غير محددة'} · المنطقة: ${ctx.report.area ?? 'غير محددة'}`,
    `وصف المُبلّغ: ${ctx.report.description}`,
    ctx.report.summary ? `ملخص: ${ctx.report.summary}` : '',
    '',
    'المحادثة (الأقدم أولاً):',
    ...ctx.messages.slice(-30).map((m) => `${who[m.side]}: ${m.body}`),
  ].filter((l) => l !== '').join('\n');
}

async function geminiJson<T>(system: string, user: string, schema: object, parse: (v: unknown) => T): Promise<{ value: T; model: string } | null> {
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

/**
 * A draft reply for the reviewer to edit and send. It must stay factual: no promised dates or actions
 * that are not in the conversation, polite Modern Standard Arabic, short. The reviewer is always the sender.
 */
export async function suggestReply(ctx: ChatContext): Promise<{ reply: string; model: string }> {
  const live = await geminiJson(
    `أنت تساعد موظفاً في «${ctx.team}» على الرد على مواطن أرسل بلاغاً عن مشكلة في حيّه أو مخيمه عبر منصة بلّغ.
اكتب رداً واحداً قصيراً (جملتان إلى أربع) بالعربية الفصحى البسيطة، مهذباً ومتعاطفاً وعملياً.
- اعتمد فقط على المعلومات الموجودة. لا تعد بمواعيد أو إجراءات غير مذكورة.
- إن كان ينقصك شيء لمتابعة البلاغ (مكان أدق، صورة أوضح، وقت حدوث المشكلة) فاطلبه بوضوح.
- لا تطلب رقم هاتف أو هوية أو أي بيانات شخصية.
- لا تذكر أنك ذكاء اصطناعي.`,
    chatTranscript(ctx),
    { type: 'object', properties: { reply: { type: 'string' } }, required: ['reply'] },
    (v) => z.object({ reply: z.string().min(2).max(1200) }).parse(v).reply.trim(),
  );
  if (live) return { reply: live.value, model: live.model };
  return { reply: mockReply(ctx), model: 'mock' };
}

function mockReply(ctx: ChatContext) {
  const last = [...ctx.messages].reverse().find((m) => m.side === 'REPORTER')?.body ?? '';
  const asksWhen = /متى|موعد|كم يوم|إمتى|امتى/.test(last);
  const byStatus: Record<string, string> = {
    NEW: 'وصلنا بلاغك وسنبدأ مراجعته قريباً.',
    UNDER_REVIEW: 'بلاغك قيد المراجعة الآن لدى الفريق.',
    VERIFIED: 'تحققنا من البلاغ وأُحيل للمتابعة الميدانية.',
    CLOSED: 'سُجّلت المشكلة كمعالجة. إن كانت ما زالت قائمة فأخبرنا لنعيد فتح البلاغ.',
    REJECTED: 'لم نتمكن من اعتماد البلاغ بصيغته الحالية، ويمكنك إرسال صورة أوضح للمشكلة.',
    DUPLICATE: 'هذا البلاغ مرتبط ببلاغ سابق عن المشكلة نفسها، وتأكيدك يرفع أولويتها.',
  };
  return `شكراً لتواصلك بخصوص البلاغ ${ctx.report.reference}. ${byStatus[ctx.report.status] ?? ''}${asksWhen ? ' لا يمكننا تحديد موعد دقيق الآن، وسنبلغك فور أي تحديث.' : ''}`.trim();
}

/** A few lines a reviewer can read instead of the whole thread, plus what is still pending. */
export async function summarizeConversation(ctx: ChatContext): Promise<{ summary: string; pending: string[]; model: string }> {
  const live = await geminiJson(
    `لخّص محادثة بين مواطن وفريق «${ctx.team}» حول بلاغ. اكتب ملخصاً في سطرين أو ثلاثة بالعربية، ثم قائمة قصيرة بما ينتظر رداً أو إجراءً (فارغة إن لم يوجد). لا تضف معلومات غير موجودة.`,
    chatTranscript(ctx),
    { type: 'object', properties: { summary: { type: 'string' }, pending: { type: 'array', items: { type: 'string' } } }, required: ['summary', 'pending'] },
    (v) => z.object({ summary: z.string(), pending: z.array(z.string()).max(6) }).parse(v),
  );
  if (live) return { ...live.value, model: live.model };
  const fromReporter = ctx.messages.filter((m) => m.side === 'REPORTER');
  const lastSide = ctx.messages.filter((m) => m.side !== 'SYSTEM').at(-1)?.side;
  return {
    summary: `${ctx.messages.length} رسالة حول البلاغ ${ctx.report.reference} (${STATUS_AR[ctx.report.status] ?? ''}). كتب المُبلّغ ${fromReporter.length} رسالة${fromReporter.length ? `، آخرها: «${fromReporter.at(-1)!.body.slice(0, 120)}»` : ''}.`,
    pending: lastSide === 'REPORTER' ? ['رسالة المُبلّغ الأخيرة بلا رد'] : [],
    model: 'mock',
  };
}

// ───────────────────────── Image-first reporting: a draft before submitting ─────────────────────────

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

function draftInstructions(categories: AnalysisCategory[]) {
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
