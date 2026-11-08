/**
 * Weekly AI briefing: the last 7 days for an organization (or the platform) in a few readable sentences,
 * with risks and concrete next steps. The numbers are computed here; Gemini only writes them up, and is
 * told to use no number that is not in the facts. Without a key (or if Gemini fails) a plain template
 * writes the same briefing from the same facts, so the page always works.
 */
import { z } from 'zod';
import { config } from '../config.ts';
import { prisma } from '../db.ts';
import type { Prisma, ReportStatus } from '../generated/prisma/client.ts';
import { HttpError } from '../lib/errors.ts';
import { geminiJson } from './ai/gemini.ts';
import { analytics } from './analytics.ts';

const DAY = 86_400_000;
const AWAITING: ReportStatus[] = ['NEW', 'UNDER_REVIEW', 'VERIFIED', 'IN_PROGRESS'];
/** Free Gemini keys allow ~20 requests a day: one fresh briefing per scope every 10 minutes at most. */
export const REGENERATE_MINUTES = 10;

export type BriefingFacts = Awaited<ReturnType<typeof briefingFacts>>;

export const briefingContentSchema = z.object({
  headline: z.string().max(160),
  summary: z.string().max(800),
  highlights: z.array(z.string().max(240)).max(5),
  risks: z.array(z.string().max(240)).max(4),
  recommendations: z.array(z.object({ action: z.string().max(200), reason: z.string().max(240) })).max(4),
});
export type BriefingContent = z.infer<typeof briefingContentSchema>;

const PRIORITY_AR = { LOW: 'منخفضة', MEDIUM: 'متوسطة', HIGH: 'عالية', URGENT: 'عاجلة' } as const;
const STATUS_AR: Record<ReportStatus, string> = { NEW: 'جديد', UNDER_REVIEW: 'قيد المراجعة', VERIFIED: 'موثّق', IN_PROGRESS: 'قيد المعالجة', CLOSED: 'مغلق', REJECTED: 'مرفوض', DUPLICATE: 'مكرر' };
const SEVERITY_AR = { LOW: 'منخفضة', MEDIUM: 'متوسطة', HIGH: 'عالية', CRITICAL: 'حرجة' } as const;

const round = (n: number | null | undefined) => (n == null ? null : Math.round(n * 10) / 10);

export async function briefingFacts(scope: Prisma.ReportWhereInput, now = new Date()) {
  const thisWeek = { from: new Date(now.getTime() - 7 * DAY), to: now };
  const lastWeek = { from: new Date(now.getTime() - 14 * DAY), to: thisWeek.from };
  const [cur, prev] = await Promise.all([analytics(scope, thisWeek, { ai: true }), analytics(scope, lastWeek)]);

  const awaiting = await prisma.report.findMany({
    where: { AND: [scope, { status: { in: AWAITING } }] },
    select: {
      reference: true, status: true, priorityLevel: true, priorityScore: true, confirmationsCount: true, createdAt: true,
      category: { select: { nameAr: true } }, area: { select: { name: true } },
    },
    orderBy: [{ priorityScore: 'desc' }, { createdAt: 'asc' }],
  });
  const ageDays = (d: Date) => Math.floor((now.getTime() - d.getTime()) / DAY);
  const unreviewed = awaiting.filter((r) => r.status !== 'VERIFIED');

  return {
    period: { from: thisWeek.from.toISOString(), to: now.toISOString() },
    thisWeek: {
      received: cur.totals.received,
      closed: cur.totals.closed,
      rejected: cur.totals.rejected,
      duplicates: cur.totals.duplicates,
      confirmations: cur.totals.confirmations,
      medianHoursToReview: round(cur.timing.medianHoursToReview),
      medianHoursToClose: round(cur.timing.medianHoursToClose),
      // Arabic labels throughout, so the model writes «عالية» rather than copying "HIGH".
      bySeverity: Object.fromEntries(Object.entries(cur.bySeverity).map(([k, v]) => [SEVERITY_AR[k as keyof typeof SEVERITY_AR], v])),
      topCategories: cur.byCategory.slice(0, 6).map((c) => ({ name: c.nameAr, count: c.count, open: c.open })),
      topAreas: cur.byArea.slice(0, 6).map((a) => ({ name: a.name, count: a.count, open: a.open, medianHoursToReview: round(a.medianHoursToReview) })),
    },
    lastWeek: {
      received: prev.totals.received,
      closed: prev.totals.closed,
      medianHoursToReview: round(prev.timing.medianHoursToReview),
      topCategories: prev.byCategory.slice(0, 6).map((c) => ({ name: c.nameAr, count: c.count })),
    },
    backlog: {
      awaitingAction: awaiting.length,
      notYetReviewed: unreviewed.length,
      notReviewedAfter48h: unreviewed.filter((r) => now.getTime() - r.createdAt.getTime() > 2 * DAY).length,
      oldestAwaitingDays: awaiting.length ? Math.max(...awaiting.map((r) => ageDays(r.createdAt))) : 0,
    },
    urgent: awaiting.filter((r) => r.priorityLevel === 'URGENT' || r.priorityLevel === 'HIGH').slice(0, 5).map((r) => ({
      reference: r.reference, category: r.category?.nameAr ?? 'بانتظار التصنيف', area: r.area?.name ?? 'خارج المناطق المعرّفة',
      priority: PRIORITY_AR[r.priorityLevel], status: STATUS_AR[r.status], ageDays: ageDays(r.createdAt), confirmations: r.confirmationsCount,
    })),
    ai: cur.ai ? { checkedByReviewers: cur.ai.checkedByReviewers, agreementRate: cur.ai.agreementRate } : null,
  };
}

const INSTRUCTIONS = `You write the weekly briefing for a team that responds to residents' reports of problems in
neighbourhoods and displacement camps (waste, standing water, sewage, damaged walkways, electrical hazards…).
You receive JSON facts about the last 7 days and the 7 days before. Write in clear Modern Standard Arabic for
busy field managers.

Strict rules:
- Use ONLY numbers, names and references that appear in the facts. Never invent or estimate a number.
- Compare with last week only where both numbers exist. Say "لا تكفي البيانات" rather than guess.
- "headline": one short sentence with the single most important point of the week.
- "summary": 2–3 sentences: volume, response speed, what changed.
- "highlights": up to 4 short factual points (what went well or notable patterns: a category rising, an area with many reports).
- "risks": up to 3 points needing attention (old unreviewed reports, urgent reports waiting, slow areas). Mention report references when given.
- "recommendations": up to 4 concrete actions for next week, each with a one-line reason tied to a fact.
- If there were no reports at all, say so plainly and keep lists short.
- Everything in Arabic: no English words or codes (except report references like BL-2026-000123).
- No greetings, no markdown, no emojis, no personal data.`;

const CONTENT_JSON_SCHEMA = {
  type: 'object',
  properties: {
    headline: { type: 'string' },
    summary: { type: 'string' },
    highlights: { type: 'array', items: { type: 'string' } },
    risks: { type: 'array', items: { type: 'string' } },
    recommendations: { type: 'array', items: { type: 'object', properties: { action: { type: 'string' }, reason: { type: 'string' } }, required: ['action', 'reason'] } },
  },
  required: ['headline', 'summary', 'highlights', 'risks', 'recommendations'],
};

export async function writeBriefing(facts: BriefingFacts, scopeName: string): Promise<{ content: BriefingContent; model: string }> {
  const ai = await geminiJson(INSTRUCTIONS, `الجهة: ${scopeName}\n\nFacts:\n${JSON.stringify(facts)}`, CONTENT_JSON_SCHEMA, (v) => {
    const c = v as BriefingContent;
    // Trim over-long lists rather than failing: the content is still useful.
    return briefingContentSchema.parse({ ...c, highlights: c.highlights?.slice(0, 5), risks: c.risks?.slice(0, 4), recommendations: c.recommendations?.slice(0, 4) });
  });
  if (ai) return { content: ai.value, model: ai.model };
  return { content: templateBriefing(facts), model: `template:${config.GEMINI_MODEL}` };
}

/** The same briefing written by rules: used offline, in tests, and when Gemini is unavailable. */
export function templateBriefing(f: BriefingFacts): BriefingContent {
  const w = f.thisWeek;
  const p = f.lastWeek;
  if (w.received === 0 && f.backlog.awaitingAction === 0) {
    return {
      headline: 'أسبوع هادئ: لا بلاغات جديدة ولا بلاغات معلّقة.',
      summary: 'لم يصل أي بلاغ خلال الأيام السبعة الماضية، ولا توجد بلاغات بانتظار إجراء.',
      highlights: [], risks: [],
      recommendations: [{ action: 'التعريف بالمنصة في المناطق التابعة لكم', reason: 'غياب البلاغات قد يعني أن السكان لا يعرفون بوجود المنصة.' }],
    };
  }
  const change = p.received ? Math.round(((w.received - p.received) / p.received) * 100) : null;
  const trend = change == null ? '' : change === 0 ? ' (العدد نفسه كالأسبوع الماضي)' : ` (${change > 0 ? 'ارتفاع' : 'انخفاض'} ${Math.abs(change)}% عن الأسبوع الماضي)`;
  const top = w.topCategories[0];
  const busiest = w.topAreas[0];

  const highlights: string[] = [];
  if (top) highlights.push(`الفئة الأكثر بلاغاً: ${top.name} (${top.count}).`);
  if (busiest) highlights.push(`المنطقة الأكثر بلاغاً: ${busiest.name} (${busiest.count}، منها ${busiest.open} مفتوحة).`);
  if (w.closed) highlights.push(`أُغلق ${w.closed} بلاغ بعد معالجته.`);
  if (w.confirmations) highlights.push(`أكّد السكان البلاغات ${w.confirmations} مرة.`);

  const risks: string[] = [];
  if (f.backlog.notReviewedAfter48h) risks.push(`${f.backlog.notReviewedAfter48h} بلاغ لم يُراجع منذ أكثر من 48 ساعة.`);
  for (const u of f.urgent.slice(0, 2)) risks.push(`البلاغ ${u.reference} (${u.category}، ${u.area}) أولويته ${u.priority} وينتظر منذ ${u.ageDays} يوم.`);

  const recommendations: BriefingContent['recommendations'] = [];
  if (f.urgent.length) recommendations.push({ action: `البدء بالبلاغ ${f.urgent[0].reference}`, reason: 'أعلى أولوية بين البلاغات المنتظرة.' });
  if (f.backlog.notReviewedAfter48h) recommendations.push({ action: 'تخصيص وقت يومي لمراجعة البلاغات الجديدة', reason: `${f.backlog.notReviewedAfter48h} بلاغ تجاوز 48 ساعة دون مراجعة.` });
  if (busiest && busiest.open > 0) recommendations.push({ action: `زيارة ميدانية إلى ${busiest.name}`, reason: `فيها ${busiest.open} بلاغ مفتوح هذا الأسبوع.` });

  return {
    headline: top ? `${w.received} بلاغ هذا الأسبوع، أكثرها عن ${top.name}.` : `${w.received} بلاغ هذا الأسبوع.`,
    summary: `وصل ${w.received} بلاغ خلال الأيام السبعة الماضية${trend}. `
      + (w.medianHoursToReview != null ? `استغرقت المراجعة ${w.medianHoursToReview} ساعة في المتوسط (الوسيط). ` : '')
      + `ينتظر ${f.backlog.awaitingAction} بلاغ إجراءً، منها ${f.backlog.notYetReviewed} لم يُراجع بعد.`,
    highlights: highlights.slice(0, 4),
    risks: risks.slice(0, 3),
    recommendations: recommendations.slice(0, 4),
  };
}

/** Latest briefing for a scope (organizationId null = whole platform). */
export function latestBriefing(organizationId: number | null) {
  return prisma.briefing.findFirst({
    where: { organizationId },
    orderBy: { createdAt: 'desc' },
    select: { id: true, periodStart: true, periodEnd: true, content: true, facts: true, model: true, createdAt: true, createdBy: { select: { name: true } } },
  });
}

export async function createBriefing(organizationId: number | null, scope: Prisma.ReportWhereInput, scopeName: string, userId: number) {
  const last = await prisma.briefing.findFirst({ where: { organizationId }, orderBy: { createdAt: 'desc' }, select: { createdAt: true } });
  if (last && Date.now() - last.createdAt.getTime() < REGENERATE_MINUTES * 60_000) throw HttpError.tooMany('briefing.tooSoon');
  const facts = await briefingFacts(scope);
  const { content, model } = await writeBriefing(facts, scopeName);
  await prisma.briefing.create({
    data: {
      organizationId, periodStart: new Date(facts.period.from), periodEnd: new Date(facts.period.to),
      facts: facts as unknown as Prisma.InputJsonValue, content, model, createdById: userId,
    },
  });
  return latestBriefing(organizationId);
}
