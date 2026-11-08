import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.ts';
import { prisma } from '../src/db.ts';
import { loginAs, photoWithGps } from './helpers.ts';

const app = createApp();
let admin = '';
let citizen = '';
let reviewer = '';
let expId = 0;

// Labelled samples whose descriptions name the problem (the mock reads keywords from text).
const SAMPLES: [string, string, string][] = [
  ['نفايات متراكمة عند مدخل المخيم', 'WASTE', 'NORMAL'],
  ['أكياس قمامة كثيرة بجانب الخيام', 'WASTE', 'NORMAL'],
  ['تجمع مياه أمطار يغمر الممر', 'WATER_POOLING', 'NORMAL'],
  ['بركة مياه راكدة أمام المدرسة', 'WATER_POOLING', 'UNCLEAR_IMAGE'],
  ['أسلاك كهرباء مكشوفة فوق الخيام', 'ELECTRICAL_HAZARD', 'NORMAL'],
  ['عمود كهرباء مائل بعد العاصفة', 'ELECTRICAL_HAZARD', 'MISLEADING_TEXT'],
];

beforeAll(async () => {
  admin = await loginAs(app, 'admin@balligh.test');
  citizen = await loginAs(app, 'citizen@balligh.test');
  reviewer = await loginAs(app, 'reviewer@balligh.test');
});

describe('experiment setup', () => {
  it('is for system admins only', async () => {
    expect((await request(app).get('/api/v1/admin/experiments').set('Cookie', reviewer)).status).toBe(403);
  });

  it('creates an experiment with three conditions and two repeats', async () => {
    const res = await request(app).post('/api/v1/admin/experiments').set('Cookie', admin)
      .send({ name: 'صورة مقابل صورة ووصف', repeats: 2, methods: ['IMAGE', 'IMAGE_TEXT', 'TEXT'], thinking: 'low' });
    expect(res.status).toBe(201);
    expId = res.body.experiment.id;
  });

  it('adds labelled samples (image re-encoded, unknown categories refused)', async () => {
    for (const [i, [description, trueCategory, condition]] of SAMPLES.entries()) {
      const r = await request(app).post(`/api/v1/admin/experiments/${expId}/samples`).set('Cookie', admin)
        .field('description', description).field('trueCategory', trueCategory).field('condition', condition)
        .attach('image', await photoWithGps(40 + i), { filename: 's.jpg', contentType: 'image/jpeg' });
      expect(r.status).toBe(201);
    }
    const bad = await request(app).post(`/api/v1/admin/experiments/${expId}/samples`).set('Cookie', admin)
      .field('description', 'وصف كافٍ للعينة التجريبية').field('trueCategory', 'NOPE')
      .attach('image', await photoWithGps(9), { filename: 's.jpg', contentType: 'image/jpeg' });
    expect(bad.body.error).toBe('reports.unknownCategory');
  });

  it('imports verified reports, but never ones with AI-written descriptions', async () => {
    const submit = async (description: string, origin: string, seed: number) => {
      const r = await request(app).post('/api/v1/reports').set('Cookie', citizen)
        .field('description', description).field('latitude', 31.45).field('longitude', 34.41 + seed / 10_000).field('descriptionOrigin', origin)
        .attach('images', await photoWithGps(seed), { filename: 'p.jpg', contentType: 'image/jpeg' });
      await request(app).post(`/api/v1/review/reports/${r.body.report.id}/status`).set('Cookie', reviewer).send({ status: 'VERIFIED' });
      return r.body.report.id as number;
    };
    const human = await submit('نفايات متراكمة قرب نقطة المياه', 'USER', 60);
    await submit('نفايات ظاهرة في الصورة بجانب الطريق', 'AI_DRAFT', 61);
    const res = await request(app).post(`/api/v1/admin/experiments/${expId}/import`).set('Cookie', admin).send({ perCategory: 10 });
    expect(res.body).toMatchObject({ added: 1, skippedAiDescriptions: 1, byCategory: { WASTE: 1 } });
    const sample = await prisma.experimentSample.findFirstOrThrow({ where: { experimentId: expId, sourceReportId: { not: null } } });
    expect(sample.sourceReportId).toBe(human);
  });
});

describe('running and results', () => {
  it('runs every sample under every condition and repeat', async () => {
    const res = await request(app).post(`/api/v1/admin/experiments/${expId}/run`).set('Cookie', admin);
    expect(res.status).toBe(202);
    const p = await request(app).get(`/api/v1/admin/experiments/${expId}/progress`).set('Cookie', admin);
    expect(p.body).toMatchObject({ status: 'DONE', progress: { total: 7 * 3 * 2, done: 42, failed: 0 } });
    // settings and samples are fixed once results exist
    expect((await request(app).patch(`/api/v1/admin/experiments/${expId}`).set('Cookie', admin).send({ repeats: 3 })).body.error).toBe('experiments.locked');
  });

  it('reports metrics per condition, consistency, and a paired significance test', async () => {
    const res = await request(app).get(`/api/v1/admin/experiments/${expId}/results`).set('Cookie', admin);
    const by = Object.fromEntries(res.body.byMethod.map((m: { method: string }) => [m.method, m]));
    // the mock reads the description: with text every sample is right
    expect(by.IMAGE_TEXT.metrics.accuracy).toBe(1);
    expect(by.TEXT.metrics.accuracy).toBe(1);
    expect(by.IMAGE.metrics.accuracy).toBeLessThan(1);
    expect(by.IMAGE_TEXT.repeats).toBe(2);
    expect(by.IMAGE_TEXT.consistency).toBe(1); // deterministic mock
    expect(by.IMAGE.conditions.NORMAL.n).toBe(5); // 4 typed + 1 imported
    expect(by.IMAGE.metrics.matrix.length).toBe(by.IMAGE.metrics.labels.length);

    const cmp = res.body.comparisons.find((c: { a: string; b: string }) => c.a === 'IMAGE' && c.b === 'IMAGE_TEXT');
    expect(cmp.mcnemar.onlyA).toBe(0);
    expect(cmp.mcnemar.onlyB).toBe(7 - Math.round(by.IMAGE.metrics.accuracy * 7));
    expect(cmp.changed.every((c: { effect: string }) => c.effect === 'fixed')).toBe(true);
  });

  it('exports one row per sample for the report appendix', async () => {
    const res = await request(app).get(`/api/v1/admin/experiments/${expId}/results.csv`).set('Cookie', admin);
    const lines = res.text.trim().split('\r\n');
    expect(lines).toHaveLength(8);
    expect(lines[0]).toContain('IMAGE#1_pred');
    expect(lines[0]).toContain('IMAGE_TEXT#2_correct');
  });

  it('marks experiments left running by a stopped server', async () => {
    const { markInterrupted } = await import('../src/services/experiments.ts');
    const e = await prisma.experiment.create({ data: { name: 'x', model: 'm', methods: ['IMAGE', 'TEXT'], status: 'RUNNING' } });
    await markInterrupted();
    expect((await prisma.experiment.findUniqueOrThrow({ where: { id: e.id } })).status).toBe('FAILED');
  });
});

describe('quota handling', () => {
  it('recognises quota refusals and reads the suggested wait', async () => {
    const { isQuotaError, retryDelayMs } = await import('../src/services/experiments.ts');
    const real = '429 {"error":{"code":429,"message":"You exceeded your current quota ... Please retry in 38.2s.","status":"RESOURCE_EXHAUSTED"}}';
    expect(isQuotaError(real)).toBe(true);
    expect(isQuotaError('invalid response: expected string')).toBe(false);
    expect(retryDelayMs(real)).toBe(39_200);
    expect(retryDelayMs('429 "retryDelay": "12s"')).toBe(13_000);
    expect(retryDelayMs('429 no hint')).toBe(60_000);
  });
});

describe('daily quota', () => {
  it('tells the daily quota apart from the per-minute one', async () => {
    const { isDailyQuota, retryAfterSeconds, DailyQuotaError } = await import('../src/services/experiments.ts');
    const daily = '429 {"error":{"code":429,"details":[{"quotaId":"GenerateRequestsPerDayPerProjectPerModel-FreeTier","quotaValue":"20"},{"retryDelay":"80786s"}]}}';
    const minute = '429 {"error":{"code":429,"message":"... per minute limit exceeded ... Please retry in 38.2s."}}';
    expect(isDailyQuota(daily)).toBe(true);
    expect(isDailyQuota(minute)).toBe(false);
    expect(retryAfterSeconds(daily)).toBe(80786);
    expect(new DailyQuotaError(80786).message).toContain('بعد نحو 22 ساعة');
  });
});
