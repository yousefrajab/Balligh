import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app.ts';
import { prisma } from '../src/db.ts';
import { templateBriefing, type BriefingFacts } from '../src/services/briefing.ts';
import { loginAs, photoWithGps } from './helpers.ts';

const app = createApp();

describe('weekly AI briefing', () => {
  it('an organization manager generates one, written from the facts it stores', async () => {
    const cookie = await loginAs(app, 'org@balligh.test');
    const orgId = (await prisma.organizationMember.findFirstOrThrow({ where: { user: { email: 'org@balligh.test' }, role: 'ORG_ADMIN' } })).organizationId;

    expect((await request(app).get(`/api/v1/org/${orgId}/briefing`).set('Cookie', cookie)).body.briefing).toBeNull();

    // A report this week inside one of the organization's areas.
    const area = await prisma.area.findFirstOrThrow({ where: { organizationId: orgId } });
    const citizen = await loginAs(app, 'citizen@balligh.test');
    const sent = await request(app).post('/api/v1/reports').set('Cookie', citizen)
      .field('description', 'مياه صرف تتسرب في الممر بين البيوت').field('latitude', (Number(area.minLat) + Number(area.maxLat)) / 2)
      .field('longitude', (Number(area.minLng) + Number(area.maxLng)) / 2)
      .attach('images', await photoWithGps(5), { filename: 'p.jpg', contentType: 'image/jpeg' });
    expect(sent.status).toBe(201);
    const res = await request(app).post(`/api/v1/org/${orgId}/briefing`).set('Cookie', cookie);
    expect(res.status).toBe(201);
    const b = res.body.briefing;
    expect(b.content.headline.length).toBeGreaterThan(5);
    expect(b.model).toMatch(/^template:/); // tests run without Gemini
    // The headline's number is the stored fact.
    expect(b.facts.thisWeek.received).toBeGreaterThanOrEqual(1);
    expect(b.content.headline).toContain(String(b.facts.thisWeek.received));
    expect(b.facts.backlog.awaitingAction).toBeGreaterThanOrEqual(b.facts.backlog.notYetReviewed);

    // Saved and returned on the next visit; a new one only after a pause (free Gemini quota).
    expect((await request(app).get(`/api/v1/org/${orgId}/briefing`).set('Cookie', cookie)).body.briefing.id).toBe(b.id);
    const again = await request(app).post(`/api/v1/org/${orgId}/briefing`).set('Cookie', cookie);
    expect(again.status).toBe(429);
    expect(again.body.error).toBe('briefing.tooSoon');
  });

  it('is not available to reviewers or other organizations', async () => {
    const reviewer = await loginAs(app, 'reviewer@balligh.test');
    const org = await prisma.organization.findFirstOrThrow();
    expect((await request(app).get(`/api/v1/org/${org.id}/briefing`).set('Cookie', reviewer)).status).toBe(403);
  });

  it('a platform admin gets one for the whole platform', async () => {
    const admin = await loginAs(app, 'admin@balligh.test');
    const res = await request(app).post('/api/v1/admin/briefing').set('Cookie', admin);
    expect(res.status).toBe(201);
    expect(res.body.briefing.facts.thisWeek.received).toBe(await prisma.report.count({ where: { createdAt: { gte: new Date(res.body.briefing.periodStart) } } }));
  });

  it('says plainly when nothing happened', () => {
    const empty = {
      period: { from: '', to: '' },
      thisWeek: { received: 0, closed: 0, rejected: 0, duplicates: 0, confirmations: 0, medianHoursToReview: null, medianHoursToClose: null, bySeverity: {}, topCategories: [], topAreas: [] },
      lastWeek: { received: 0, closed: 0, medianHoursToReview: null, topCategories: [] },
      backlog: { awaitingAction: 0, notYetReviewed: 0, notReviewedAfter48h: 0, oldestAwaitingDays: 0 },
      urgent: [], ai: null,
    } as unknown as BriefingFacts;
    const c = templateBriefing(empty);
    expect(c.headline).toContain('هادئ');
    expect(c.risks).toEqual([]);
  });
});
