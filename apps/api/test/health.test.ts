/**
 * Early warning: the score, the levels and the hazards on their own; then the check opening, escalating
 * and closing alerts with notifications to the right team only; then the page and acknowledging.
 */
import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.ts';
import { prisma } from '../src/db.ts';
import { outbox } from '../src/lib/mailer.ts';
import { areaRisks, assess, reportWeight, runHealthCheck } from '../src/services/healthRisk.ts';
import { loginAs, reliefReviewer } from './helpers.ts';

const app = createApp();
const DAY = 86_400_000;
const r = (code: string, extra: Partial<{ status: string; severity: string | null; confirmationsCount: number }> = {}) =>
  ({ code, status: 'NEW', severity: null, confirmationsCount: 0, ...extra });

describe('the score', () => {
  it('weighs each report by category, severity and confirmations; fixed problems count less', () => {
    expect(reportWeight(r('SEWAGE_LEAK'))).toBe(3);
    expect(reportWeight(r('SEWAGE_LEAK', { severity: 'CRITICAL' }))).toBe(6);
    expect(reportWeight(r('WASTE', { confirmationsCount: 10 }))).toBe(2); // capped at 4 confirmations
    expect(reportWeight(r('SEWAGE_LEAK', { status: 'CLOSED' }))).toBeCloseTo(0.9);
    expect(reportWeight(r('ELECTRICAL_HAZARD'))).toBe(0); // dangerous, but not a health signal
  });

  it('a single report is not an alarm; a cluster is', () => {
    expect(assess([r('WASTE')], 'NEIGHBORHOOD').level).toBeNull();
    expect(assess([r('SEWAGE_LEAK')], 'NEIGHBORHOOD').level).toBe('WATCH');
    expect(assess([r('SEWAGE_LEAK'), r('BLOCKED_DRAIN'), r('WATER_POOLING')], 'NEIGHBORHOOD').level).toBe('WARNING');
  });

  it('sewage with a drinking-water problem is contamination: ×1.5, and three signals make it an ALERT', () => {
    const a = assess([r('SEWAGE_LEAK'), r('WATER_SUPPLY'), r('PEST')], 'NEIGHBORHOOD');
    expect(a.combined).toBe(true);
    expect(a.score).toBe(9.8); // (3 + 2 + 1.5) × 1.5 = 9.75
    expect(a.level).toBe('ALERT');
    expect(a.hazards).toEqual(['WATERBORNE', 'VECTOR']);
  });

  it('the same reports weigh more in a crowded camp', () => {
    const rows = [r('SEWAGE_LEAK'), r('WATER_POOLING')];
    expect(assess(rows, 'CAMP').score).toBeGreaterThan(assess(rows, 'NEIGHBORHOOD').score);
  });

  it('"rising" when the week doubled its usual level', () => {
    expect(assess([r('SEWAGE_LEAK'), r('WATER_POOLING')], 'NEIGHBORHOOD', 1).rising).toBe(true);
    expect(assess([r('SEWAGE_LEAK'), r('WATER_POOLING')], 'NEIGHBORHOOD', 4).rising).toBe(false);
  });
});

describe('the check, end to end', () => {
  let mawasi = 0;
  let n = 0;
  async function add(code: string, daysAgo = 1, extra: Record<string, unknown> = {}) {
    const category = await prisma.category.findUniqueOrThrow({ where: { code } });
    await prisma.report.create({
      data: {
        reference: `BL-2026-9${String(++n).padStart(5, '0')}`, description: `بلاغ اختبار ${code}`, categoryId: category.id, areaId: mawasi,
        latitude: 31.35, longitude: 34.26, publicLatitude: 31.35, publicLongitude: 34.26, createdAt: new Date(Date.now() - daysAgo * DAY), ...extra,
      },
    });
  }

  beforeAll(async () => {
    mawasi = (await prisma.area.findFirstOrThrow({ where: { name: 'مواصي خانيونس' } })).id;
  });

  it('nothing yet: no alert; two reports in a camp are only worth watching', async () => {
    expect(await runHealthCheck()).toEqual([]);
    expect(assess([r('SEWAGE_LEAK'), r('WATER_POOLING')], 'DISPLACEMENT_SITE').level).toBe('WATCH');
  });

  it('a WARNING opens an alert and tells the area team and the admins, not other organizations', async () => {
    // (3 + 1.5 + 1.5) × 1.3 for a displacement site = 7.8 → WARNING
    await add('SEWAGE_LEAK'); await add('WATER_POOLING'); await add('BLOCKED_DRAIN');
    const before = outbox.length;
    const changes = await runHealthCheck();
    expect(changes).toEqual([{ areaId: mawasi, change: 'opened', level: 'WARNING' }]);
    const mails = outbox.slice(before);
    expect(mails.map((m) => m.to)).toContain('admin@balligh.test');
    // Mawasi belongs to the relief organization: the demo municipality's reviewer is not told.
    expect(mails.map((m) => m.to)).not.toContain('reviewer@balligh.test');
    expect(mails[0].subject).toContain('مواصي خانيونس');
    expect(mails[0].text).toContain('تعقيم مياه الشرب');
  });

  it('running again without change does not repeat the notification', async () => {
    const before = outbox.length;
    expect((await runHealthCheck())[0].change).toBe('updated');
    expect(outbox.length).toBe(before);
  });

  it('getting worse escalates to ALERT and tells them again', async () => {
    await add('WATER_SUPPLY', 1, { severity: 'HIGH' }); await add('PEST');
    const before = outbox.length;
    expect((await runHealthCheck())[0]).toMatchObject({ change: 'escalated', level: 'ALERT' });
    expect(outbox.length).toBeGreaterThan(before);
    expect(outbox.at(-1)!.subject).toContain('تصاعد');
  });

  it('the page shows it to admins, with the risk of every area', async () => {
    const admin = await loginAs(app, 'admin@balligh.test');
    const res = await request(app).get('/api/v1/review/health').set('Cookie', admin);
    expect(res.status).toBe(200);
    expect(res.body.areas[0].area.name).toBe('مواصي خانيونس');
    expect(res.body.areas[0].level).toBe('ALERT');
    expect(res.body.areas[0].daily).toHaveLength(14);
    expect(res.body.alerts[0].level).toBe('ALERT');
  });

  it("another organization's reviewer neither sees nor acknowledges it", async () => {
    const reviewer = await loginAs(app, 'reviewer@balligh.test');
    const page = await request(app).get('/api/v1/review/health').set('Cookie', reviewer);
    expect(page.body.areas.map((a: { area: { name: string } }) => a.area.name)).not.toContain('مواصي خانيونس');
    expect(page.body.alerts).toHaveLength(0);
    const alert = await prisma.healthAlert.findFirstOrThrow({ where: { areaId: mawasi } });
    expect((await request(app).post(`/api/v1/review/health/alerts/${alert.id}/acknowledge`).set('Cookie', reviewer).send({ note: 'تمت المتابعة' })).status).toBe(404);
    expect((await request(app).post('/api/v1/review/health/check').set('Cookie', reviewer)).status).toBe(403);
  });

  it("the area's own team acknowledges it with what is being done (audited); the admin only oversees", async () => {
    const admin = await loginAs(app, 'admin@balligh.test');
    const alert = await prisma.healthAlert.findFirstOrThrow({ where: { areaId: mawasi } });
    const byAdmin = await request(app).post(`/api/v1/review/health/alerts/${alert.id}/acknowledge`).set('Cookie', admin).send({ note: 'سأتابع الأمر' });
    expect(byAdmin.status).toBe(403);
    expect(byAdmin.body.error).toBe('review.adminOversight');
    const res = await request(app).post(`/api/v1/review/health/alerts/${alert.id}/acknowledge`).set('Cookie', await reliefReviewer(app))
      .send({ note: 'أُرسل فريق صيانة الصرف وصهريج مياه معقّمة' });
    expect(res.status).toBe(200);
    expect(res.body.alert.acknowledgedAt).toBeTruthy();
    expect(await prisma.auditLog.count({ where: { action: 'health.acknowledged', entityId: alert.id } })).toBe(1);
  });

  it('when the reports age out of the week, the alert closes by itself', async () => {
    await prisma.report.updateMany({ where: { areaId: mawasi, reference: { startsWith: 'BL-2026-9' } }, data: { createdAt: new Date(Date.now() - 20 * DAY) } });
    expect((await runHealthCheck())[0]).toMatchObject({ change: 'resolved' });
    expect((await prisma.healthAlert.findFirstOrThrow({ where: { areaId: mawasi } })).resolvedAt).toBeTruthy();
    // ...and they now form the baseline that "rising" is measured against.
    const [risk] = await areaRisks([mawasi]);
    expect(risk.level).toBeNull();
    expect(risk.baseline).toBeGreaterThan(0);
  });
});
