import { randomBytes } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { config } from '../config.ts';
import { prisma } from '../db.ts';
import type { AiMethod } from '../generated/prisma/client.ts';
import { HttpError } from '../lib/errors.ts';
import { analyze, NOT_A_PROBLEM, type AnalysisCategory } from './ai.ts';
import { imageForAnalysis, UPLOAD_ROOT } from './images.ts';
import { getSettings } from './settings.ts';
import { agreement, classificationMetrics, mcnemar, meanStd, percentileOf, type Pair } from './metrics.ts';

/**
 * The research experiment (docs/SPEC.md §10): the same labelled samples classified by Gemini under
 * several conditions (image only, image + description, description only), with repeats for consistency.
 * Runs happen in the background and can be resumed: a (run, sample) pair is done once it has a result.
 */

export const METHODS: AiMethod[] = ['IMAGE', 'IMAGE_TEXT', 'TEXT'];
export const CONDITIONS = ['NORMAL', 'UNCLEAR_IMAGE', 'MISLEADING_TEXT'] as const;

const methodsOf = (m: unknown): AiMethod[] => (Array.isArray(m) ? m.filter((x): x is AiMethod => METHODS.includes(x as AiMethod)) : ['IMAGE', 'IMAGE_TEXT']);

// ───────── Samples ─────────

async function saveSampleImage(experimentId: number, jpeg: Buffer) {
  const dir = path.join('experiments', String(experimentId));
  await mkdir(path.join(UPLOAD_ROOT, dir), { recursive: true });
  const name = `${Date.now().toString(36)}-${randomBytes(5).toString('hex')}.jpg`;
  await writeFile(path.join(UPLOAD_ROOT, dir, name), jpeg);
  return `${dir.split(path.sep).join('/')}/${name}`;
}

export async function addSample(experimentId: number, image: Buffer, input: { description: string; trueCategory: string; condition: string; notes?: string | null }) {
  const imagePath = await saveSampleImage(experimentId, await imageForAnalysis(image));
  return prisma.experimentSample.create({ data: { experimentId, imagePath, ...input, notes: input.notes ?? null } });
}

/**
 * Ground truth from real use: verified or closed reports, labelled with the category the reviewer
 * confirmed. Reports whose description the AI drafted are left out: that text was derived from the
 * same photo, so it is not independent evidence and would inflate the image + text result.
 */
export async function importFromReports(experimentId: number, opts: { perCategory: number }) {
  const already = new Set((await prisma.experimentSample.findMany({ where: { experimentId, sourceReportId: { not: null } }, select: { sourceReportId: true } })).map((s) => s.sourceReportId));
  const reports = await prisma.report.findMany({
    where: { status: { in: ['VERIFIED', 'IN_PROGRESS', 'CLOSED'] }, categoryId: { not: null }, descriptionOrigin: { in: ['USER', 'VOICE'] }, images: { some: {} } },
    include: { category: true, images: { orderBy: { sortOrder: 'asc' }, take: 1 } },
    orderBy: { createdAt: 'desc' },
  });
  const taken = new Map<string, number>();
  let added = 0;
  let skippedAi = 0;
  for (const r of reports) {
    if (already.has(r.id)) continue;
    const code = r.category!.code;
    if ((taken.get(code) ?? 0) >= opts.perCategory) continue;
    const jpeg = await readFile(path.join(UPLOAD_ROOT, r.images[0].path)).catch(() => null);
    if (!jpeg) continue;
    await prisma.experimentSample.create({
      data: { experimentId, imagePath: await saveSampleImage(experimentId, jpeg), description: r.description, trueCategory: code, sourceReportId: r.id, notes: r.reference },
    });
    taken.set(code, (taken.get(code) ?? 0) + 1);
    added++;
  }
  skippedAi = await prisma.report.count({ where: { status: { in: ['VERIFIED', 'IN_PROGRESS', 'CLOSED'] }, descriptionOrigin: { notIn: ['USER', 'VOICE'] } } });
  return { added, skippedAiDescriptions: skippedAi, byCategory: Object.fromEntries(taken) };
}

// ───────── Running ─────────

const active = new Set<number>(); // experiments being processed by this server

export async function startExperiment(experimentId: number) {
  const exp = await prisma.experiment.findUnique({ where: { id: experimentId }, include: { _count: { select: { samples: true } } } });
  if (!exp) throw HttpError.notFound();
  if (!exp._count.samples) throw HttpError.badRequest('experiments.noSamples');
  if (active.has(experimentId)) throw HttpError.conflict('experiments.running');

  for (const method of methodsOf(exp.methods)) {
    for (let repeatIndex = 0; repeatIndex < exp.repeats; repeatIndex++) {
      const existing = await prisma.experimentRun.findFirst({ where: { experimentId, method, repeatIndex } });
      if (!existing) await prisma.experimentRun.create({ data: { experimentId, method, repeatIndex } });
    }
  }
  await prisma.experiment.update({ where: { id: experimentId }, data: { status: 'RUNNING', error: null, startedAt: exp.startedAt ?? new Date(), finishedAt: null } });
  const job = processExperiment(experimentId);
  // Mock mode is instant and deterministic: finish before answering (keeps tests simple).
  if (config.AI_MODE === 'mock' || !config.GEMINI_API_KEY) await job;
  else job.catch((err) => console.error('experiment failed', experimentId, err));
}

async function processExperiment(experimentId: number) {
  active.add(experimentId);
  try {
    const exp = await prisma.experiment.findUniqueOrThrow({ where: { id: experimentId } });
    const [runs, samples, cats, other] = await Promise.all([
      prisma.experimentRun.findMany({ where: { experimentId }, include: { results: { select: { sampleId: true } } } }),
      prisma.experimentSample.findMany({ where: { experimentId }, orderBy: { id: 'asc' } }),
      prisma.category.findMany({ where: { isActive: true, code: { not: 'OTHER' } }, orderBy: { sortOrder: 'asc' } }),
      prisma.category.findUnique({ where: { code: 'OTHER' } }),
    ]);
    const categories: AnalysisCategory[] = other ? [...cats, other] : cats;
    const jobs = runs.flatMap((run) => {
      const done = new Set(run.results.map((r) => r.sampleId));
      return samples.filter((s) => !done.has(s.id)).map((sample) => ({ run, sample }));
    });
    const images = new Map<number, Buffer>();

    // Live: one request at a time, paced to the quota (free tier: 5 per minute). A quota refusal is not a
    // model error, so it is waited out and retried rather than recorded as a wrong answer.
    const mock = config.AI_MODE === 'mock' || !config.GEMINI_API_KEY;
    const workers = mock ? 8 : 1;
    const gapMs = mock ? 0 : Math.ceil(60_000 / (await getSettings())['experiments.requestsPerMinute']);
    let lastRequest = 0;
    let next = 0;
    await Promise.all(Array.from({ length: workers }, async () => {
      while (next < jobs.length) {
        const { run, sample } = jobs[next++];
        let image = images.get(sample.id);
        if (!image && run.method !== 'TEXT') {
          image = await readFile(path.join(UPLOAD_ROOT, sample.imagePath));
          images.set(sample.id, image);
        }
        const ask = () => analyze({
          method: run.method,
          images: run.method === 'TEXT' || !image ? [] : [{ data: image, mimeType: 'image/jpeg' }],
          description: run.method === 'IMAGE' ? undefined : sample.description,
          categories,
          model: exp.model,
          temperature: exp.temperature,
          thinking: exp.thinking === 'low' ? 'low' : 'default',
        });
        let result: Awaited<ReturnType<typeof analyze>>;
        for (let attempt = 1; ; attempt++) {
          const wait = lastRequest + gapMs - Date.now();
          if (wait > 0) await sleep(wait);
          lastRequest = Date.now();
          result = await ask();
          if (result.ok || !isQuotaError(result.error)) break;
          // A daily quota will not clear in minutes: pause the whole experiment instead of recording failures.
          if (isDailyQuota(result.error)) throw new DailyQuotaError(retryAfterSeconds(result.error));
          if (attempt >= 6) break;
          await sleep(retryDelayMs(result.error));
        }
        await prisma.experimentResult.upsert({
          where: { runId_sampleId: { runId: run.id, sampleId: sample.id } },
          update: {},
          create: {
            runId: run.id, sampleId: sample.id,
            predictedCategory: result.ok ? result.analysis.category : null,
            confidence: result.ok ? result.analysis.confidence : null,
            latencyMs: result.latencyMs,
            error: result.ok ? null : result.error,
            rawResponse: result.ok ? (result.analysis as object) : undefined,
          },
        });
      }
    }));

    const now = new Date();
    await prisma.experimentRun.updateMany({ where: { experimentId }, data: { status: 'DONE', finishedAt: now } });
    await prisma.experiment.update({ where: { id: experimentId }, data: { status: 'DONE', finishedAt: now } });
  } catch (err) {
    await prisma.experiment.update({ where: { id: experimentId }, data: { status: 'FAILED', error: String((err as Error).message ?? err).slice(0, 500) } });
    if (err instanceof DailyQuotaError) return; // paused, not crashed: the admin resumes later
    throw err;
  } finally {
    active.delete(experimentId);
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
export const isQuotaError = (error: string) => /^429\b|RESOURCE_EXHAUSTED|quota/i.test(error);
/** Gemini says how long to wait ("retry in 38.2s" / "retryDelay": "38s"); default to a full minute. */
export function retryDelayMs(error: string) {
  const m = error.match(/retry(?:Delay)?\D{0,6}(\d+(?:\.\d+)?)\s*s/i);
  return Math.min(120_000, Math.max(5_000, m ? Math.ceil(Number(m[1]) * 1000) + 1000 : 60_000));
}

/** The per-day quota (free tier: 20 requests per model per day) as opposed to the per-minute one. */
export const isDailyQuota = (error: string) => /PerDay|per day/i.test(error) || (retryAfterSeconds(error) ?? 0) > 600;

export function retryAfterSeconds(error: string): number | null {
  const m = error.match(/retry(?:Delay)?\D{0,6}(\d+(?:\.\d+)?)\s*s/i);
  return m ? Math.ceil(Number(m[1])) : null;
}

export class DailyQuotaError extends Error {
  constructor(seconds: number | null) {
    const hours = seconds ? Math.max(1, Math.round(seconds / 3600)) : null;
    super(`انتهت الحصة اليومية لمفتاح Gemini (المفتاح المجاني: 20 طلباً في اليوم لكل نموذج). توقفت التجربة مؤقتاً دون احتساب أي إجابة خاطئة؛ اضغط «استئناف»${hours ? ` بعد نحو ${hours} ساعة` : ' لاحقاً'}، أو استخدم مفتاحاً مدفوعاً.`);
  }
}

/** Clears the failed classifications so a resume runs only those again. */
export async function resetFailed(experimentId: number) {
  const r = await prisma.experimentResult.deleteMany({ where: { run: { experimentId }, predictedCategory: null } });
  return r.count;
}

/** On start-up, experiments left RUNNING by a stopped server are marked so the admin can resume them. */
export async function markInterrupted() {
  await prisma.experiment.updateMany({ where: { status: 'RUNNING' }, data: { status: 'FAILED', error: 'توقف الخادم أثناء التشغيل. اضغط «استئناف» لإكمال العينات المتبقية.' } });
}

export async function progress(experimentId: number) {
  const [runs, samples, results, failed] = await Promise.all([
    prisma.experimentRun.count({ where: { experimentId } }),
    prisma.experimentSample.count({ where: { experimentId } }),
    prisma.experimentResult.count({ where: { run: { experimentId } } }),
    prisma.experimentResult.count({ where: { run: { experimentId }, predictedCategory: null } }),
  ]);
  return { total: runs * samples, done: results, failed, running: active.has(experimentId) };
}

// ───────── Results ─────────

const METHOD_AR: Record<AiMethod, string> = { IMAGE: 'الصورة وحدها', IMAGE_TEXT: 'الصورة مع الوصف', TEXT: 'الوصف وحده' };

export async function experimentResults(experimentId: number) {
  const exp = await prisma.experiment.findUniqueOrThrow({ where: { id: experimentId } });
  const [samples, runs, cats] = await Promise.all([
    prisma.experimentSample.findMany({ where: { experimentId }, orderBy: { id: 'asc' } }),
    prisma.experimentRun.findMany({ where: { experimentId }, include: { results: true }, orderBy: [{ method: 'asc' }, { repeatIndex: 'asc' }] }),
    prisma.category.findMany({ orderBy: { sortOrder: 'asc' }, select: { code: true, nameAr: true } }),
  ]);
  const labelOrder = [...cats.map((c) => c.code), NOT_A_PROBLEM];
  const names = Object.fromEntries([...cats.map((c) => [c.code, c.nameAr]), [NOT_A_PROBLEM, 'ليست مشكلة'], ['FAILED', 'فشل']]);
  const truth = new Map(samples.map((s) => [s.id, s.trueCategory]));

  const predictions = (run: (typeof runs)[number]) => new Map(run.results.map((r) => [r.sampleId, r]));
  const complete = (run: (typeof runs)[number]) => run.results.length === samples.length;

  const perRun = runs.map((run) => {
    const pairs: Pair[] = run.results.map((r) => ({ truth: truth.get(r.sampleId)!, predicted: r.predictedCategory }));
    return { id: run.id, method: run.method, repeatIndex: run.repeatIndex, complete: complete(run), metrics: classificationMetrics(pairs, labelOrder) };
  });

  const methods = methodsOf(exp.methods);
  const byMethod = methods.map((method) => {
    const mine = runs.filter((r) => r.method === method && complete(r));
    const first = mine.find((r) => r.repeatIndex === 0);
    const firstMetrics = perRun.find((p) => p.id === first?.id)?.metrics ?? null;
    const results = mine.flatMap((r) => r.results);
    const correct = results.filter((r) => r.predictedCategory === truth.get(r.sampleId));
    const wrong = results.filter((r) => r.predictedCategory !== null && r.predictedCategory !== truth.get(r.sampleId));
    const avgConf = (xs: typeof results) => (xs.length ? Math.round((xs.reduce((a, r) => a + (r.confidence ?? 0), 0) / xs.length) * 1000) / 1000 : null);
    const conditions = Object.fromEntries(CONDITIONS.map((c) => {
      const ids = samples.filter((s) => s.condition === c).map((s) => s.id);
      if (!ids.length || !first) return [c, null];
      const p = predictions(first);
      const ok = ids.filter((id) => p.get(id)?.predictedCategory === truth.get(id)).length;
      return [c, { n: ids.length, accuracy: Math.round((ok / ids.length) * 10_000) / 10_000 }];
    }));
    return {
      method,
      label: METHOD_AR[method],
      repeats: mine.length,
      metrics: firstMetrics,
      accuracy: meanStd(mine.map((r) => perRun.find((p) => p.id === r.id)!.metrics.accuracy)),
      macroF1: meanStd(mine.map((r) => perRun.find((p) => p.id === r.id)!.metrics.macro.f1)),
      consistency: mine.length > 1 ? agreement(mine.map((r) => { const p = predictions(r); return samples.map((s) => p.get(s.id)?.predictedCategory ?? null); })) : null,
      latency: { median: percentileOf(results.map((r) => r.latencyMs ?? 0).filter(Boolean), 0.5), p90: percentileOf(results.map((r) => r.latencyMs ?? 0).filter(Boolean), 0.9) },
      confidence: { whenCorrect: avgConf(correct), whenWrong: avgConf(wrong) },
      conditions,
    };
  });

  // Paired comparisons on the first repeat: does adding the description change accuracy significantly?
  const firstRun = (m: AiMethod) => runs.find((r) => r.method === m && r.repeatIndex === 0 && complete(r));
  const compare = (a: AiMethod, b: AiMethod) => {
    const ra = firstRun(a);
    const rb = firstRun(b);
    if (!ra || !rb) return null;
    const pa = predictions(ra);
    const pb = predictions(rb);
    const ok = (p: typeof pa, id: number) => p.get(id)?.predictedCategory === truth.get(id);
    const test = mcnemar(samples.map((s) => ok(pa, s.id)), samples.map((s) => ok(pb, s.id)));
    const changed = samples
      .filter((s) => pa.get(s.id)?.predictedCategory !== pb.get(s.id)?.predictedCategory)
      .map((s) => ({
        sampleId: s.id, imageUrl: `/uploads/${s.imagePath}`, description: s.description, condition: s.condition, notes: s.notes,
        truth: s.trueCategory, a: pa.get(s.id)?.predictedCategory ?? 'FAILED', b: pb.get(s.id)?.predictedCategory ?? 'FAILED',
        effect: ok(pb, s.id) && !ok(pa, s.id) ? 'fixed' : ok(pa, s.id) && !ok(pb, s.id) ? 'broke' : 'changed',
      }));
    return { a, b, aLabel: METHOD_AR[a], bLabel: METHOD_AR[b], mcnemar: test, changed };
  };

  return {
    experiment: { ...exp, methods },
    samples: { total: samples.length, byCategory: countBy(samples.map((s) => s.trueCategory)), byCondition: countBy(samples.map((s) => s.condition)) },
    names,
    byMethod,
    comparisons: [compare('IMAGE', 'IMAGE_TEXT'), methods.includes('TEXT') ? compare('TEXT', 'IMAGE_TEXT') : null].filter(Boolean),
    perRun: perRun.map(({ metrics, ...r }) => ({ ...r, accuracy: metrics.accuracy, macroF1: metrics.macro.f1, n: metrics.n, failed: metrics.failed })),
  };
}

const countBy = (xs: string[]) => xs.reduce<Record<string, number>>((acc, x) => ({ ...acc, [x]: (acc[x] ?? 0) + 1 }), {});

/** One row per sample with every run's prediction, for the report's appendix (UTF-8 BOM for Excel). */
export async function resultsCsv(experimentId: number) {
  const [samples, runs] = await Promise.all([
    prisma.experimentSample.findMany({ where: { experimentId }, orderBy: { id: 'asc' } }),
    prisma.experimentRun.findMany({ where: { experimentId }, include: { results: true }, orderBy: [{ method: 'asc' }, { repeatIndex: 'asc' }] }),
  ]);
  const cols = runs.map((r) => `${r.method}#${r.repeatIndex + 1}`);
  const header = ['sample', 'true_category', 'condition', 'source', ...cols.flatMap((c) => [`${c}_pred`, `${c}_conf`, `${c}_ms`, `${c}_correct`])];
  const q = (v: unknown) => (v === null || v === undefined ? '' : /[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
  const lines = samples.map((s) => [
    s.id, s.trueCategory, s.condition, s.notes ?? '',
    ...runs.flatMap((r) => {
      const res = r.results.find((x) => x.sampleId === s.id);
      return [res?.predictedCategory ?? (res ? 'FAILED' : ''), res?.confidence ?? '', res?.latencyMs ?? '', res ? Number(res.predictedCategory === s.trueCategory) : ''];
    }),
  ].map(q).join(','));
  return `﻿${[header.join(','), ...lines].join('\r\n')}\r\n`;
}
