/**
 * The Excel report (organization / admin): a readable workbook, not a raw dump.
 *
 *  1. الملخص        — headline numbers explained in words, key findings, status doughnut
 *  2. عبر الزمن      — received vs reviewed per period, with the backlog, and a line chart
 *  3. أنواع المشكلات  — counts, shares, fix rate, bar chart in each category's colour
 *  4. المناطق        — workload and speed per area, bar chart
 *  5. الخطورة        — severity mix, column chart
 *  6. المراجعون      — who did what, clustered bars
 *  7. الذكاء الاصطناعي — live accuracy of the AI and its most common corrections
 *  8. البلاغات       — every report (no reporter identity), filterable, with priority data bars
 *  9. دليل القراءة    — what every number and column means
 *
 * Numbers come from the same analytics() as the screens, so the file always matches the page.
 */
import { prisma } from '../db.ts';
import type { Prisma, ReportStatus } from '../generated/prisma/client.ts';
import { addr, buildXlsx, type Cell, type Row, type Sheet, sheetRange } from '../lib/xlsx.ts';
import { analytics, type Range } from './analytics.ts';

const STATUS: Record<ReportStatus, [string, string]> = {
  NEW: ['جديد', '0EA5E9'], UNDER_REVIEW: ['قيد المراجعة', 'F59E0B'], VERIFIED: ['موثّق', '10B981'], IN_PROGRESS: ['قيد المعالجة', '0D9488'],
  CLOSED: ['مغلق (حُلّ)', '64748B'], REJECTED: ['مرفوض', 'EF4444'], DUPLICATE: ['مكرر', '8B5CF6'],
};
const SEVERITY = { CRITICAL: ['حرجة', 'B91C1C'], HIGH: ['عالية', 'EA580C'], MEDIUM: ['متوسطة', 'D97706'], LOW: ['منخفضة', '65A30D'] } as const;
const AREA_TYPE = { NEIGHBORHOOD: 'حي', CAMP: 'مخيم', DISPLACEMENT_SITE: 'موقع نزوح' } as const;
const PRIORITY = { LOW: 'منخفضة', MEDIUM: 'متوسطة', HIGH: 'عالية', URGENT: 'عاجلة' } as const;
const GREEN = '16804C';
const BLUE = '2A78D6';

const fmtDate = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const n = (v: number) => new Intl.NumberFormat('en-US').format(v);
/** Hours in words: minutes under an hour, hours under two days, then days. */
export function duration(h: number | null) {
  if (h === null) return '—';
  if (h < 1) return `${Math.max(1, Math.round(h * 60))} دقيقة`;
  if (h < 48) return `${Math.round(h * 10) / 10} ساعة`;
  return `${Math.round(h / 24)} يوم`;
}
const share = (a: number, b: number) => (b ? a / b : 0);
const MONTHS = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
/** "2026-11-07" → "7 نوفمبر" / "أسبوع 7 نوفمبر" / "نوفمبر 2026", as on the screens. */
function periodLabel(start: string, bucket: 'day' | 'week' | 'month') {
  const [y, m, d] = start.split('-').map(Number);
  if (bucket === 'month') return `${MONTHS[m - 1]} ${y}`;
  return `${bucket === 'week' ? 'أسبوع ' : ''}${d} ${MONTHS[m - 1]}`;
}

/** Short, plain-language findings for the first sheet. */
function findings(a: Awaited<ReturnType<typeof analytics>>) {
  const out: string[] = [];
  const t = a.totals;
  if (!t.received) return ['لم يصل أي بلاغ في هذه الفترة.'];
  out.push(`وصل ${n(t.received)} بلاغاً في هذه الفترة، ورُوجع منها ${a.rates.reviewedShare ?? 0}%.`);
  const [c1, c2] = a.byCategory;
  if (c1) out.push(`أكثر المشكلات تكراراً: «${c1.nameAr}» بـ${n(c1.count)} بلاغاً (${Math.round(share(c1.count, t.received) * 100)}%)${c2 ? `، تليها «${c2.nameAr}» (${n(c2.count)})` : ''}.`);
  const [ar] = a.byArea;
  if (ar) out.push(`أكثر المناطق بلاغات: ${ar.name} (${n(ar.count)} بلاغاً، منها ${n(ar.open)} بانتظار المراجعة).`);
  if (a.timing.medianHoursToReview !== null) out.push(`نصف البلاغات رُوجعت خلال ${duration(a.timing.medianHoursToReview)}، و90% منها خلال ${duration(a.timing.p90HoursToReview)}.`);
  if (t.closed) out.push(`حُلّ وأُغلق ${n(t.closed)} بلاغاً${a.timing.medianHoursToClose !== null ? `، وكان الوسيط ${duration(a.timing.medianHoursToClose)} من الإبلاغ حتى الحل` : ''}.`);
  if (t.open) out.push(`ما زال ${n(t.open)} بلاغاً بانتظار المراجعة — ابدأ بالأعلى أولوية.`);
  const critical = a.bySeverity.CRITICAL + a.bySeverity.HIGH;
  if (critical) out.push(`${n(critical)} بلاغاً خطورتها عالية أو حرجة (${Math.round(share(critical, t.received) * 100)}% من الوارد).`);
  if (a.satisfaction.answers) out.push(`قيّم المُبلّغون ${n(a.satisfaction.answers)} حلاً: أكّد ${n(a.satisfaction.confirmedFixed)} أن المشكلة حُلّت، وأعاد ${n(a.satisfaction.reopened)} فتح البلاغ${a.satisfaction.avgRating !== null ? `، بمتوسط ${a.satisfaction.avgRating} من 5` : ''}.`);
  if (a.ai?.agreementRate !== null && a.ai?.agreementRate !== undefined) out.push(`اتفق تصنيف الذكاء الاصطناعي مع قرار المراجع في ${a.ai.agreementRate}% من ${n(a.ai.checkedByReviewers)} بلاغاً موثّقاً.`);
  return out;
}

/** Title (row 1), subtitle (row 2) and an empty row: every sheet opens the same way. */
function head(title: string, subtitle: string, width: number): { rows: Row[]; merges: string[] } {
  return {
    rows: [[{ v: title, s: 'title' }], [{ v: subtitle, s: 'subtitle' }], []],
    merges: [`A1:${addr(width - 1, 0)}`, `A2:${addr(width - 1, 1)}`],
  };
}

const hdr = (...names: string[]): Row => names.map((v) => ({ v, s: 'header' }));

export async function reportWorkbook(scope: Prisma.ReportWhereInput, range: Range, scopeName: string) {
  const a = await analytics(scope, range, { ai: true, reviewers: true });
  const period = `الفترة: ${fmtDate(range.from)} إلى ${fmtDate(range.to)} · أُنشئ في ${fmtDate(new Date())} · منصة بلّغ`;
  const sheets: Sheet[] = [];
  const t = a.totals;

  // ── 1. Summary ──
  {
    const S = 'الملخص';
    const { rows, merges } = head(`تقرير ${scopeName}`, period, 11);
    rows.push([{ v: 'أهم الأرقام', s: 'section' }, { v: '', s: 'section' }, { v: '', s: 'section' }, null, { v: 'البلاغات حسب حالتها الآن', s: 'section' }, { v: '', s: 'section' }, { v: '', s: 'section' }]);
    const kpis: [string, Cell, string][] = [
      ['بلاغات وصلت', { v: t.received, s: 'kpiValue' }, 'كل ما أُرسل في الفترة، بأي حالة.'],
      ['بانتظار المراجعة', { v: t.open, s: 'kpiValue' }, 'جديد أو قيد المراجعة: عمل لم يُنجز بعد.'],
      ['منشورة على الخريطة', { v: t.published, s: 'kpiValue' }, 'موثّقة أو قيد المعالجة أو مغلقة.'],
      ['حُلّت وأُغلقت', { v: t.closed, s: 'kpiValue' }, 'أغلقتها الجهة بعد معالجة المشكلة.'],
      ['مرفوضة', { v: t.rejected, s: 'kpiValue' }, 'غير صالحة، مع سبب مكتوب.'],
      ['مكررة', { v: t.duplicates, s: 'kpiValue' }, 'رُبطت ببلاغ أصلي عن المشكلة نفسها.'],
      ['تأكيدات السكان', { v: t.confirmations, s: 'kpiValue' }, '«أرى المشكلة نفسها» من سكان آخرين.'],
      ['نسبة ما رُوجع', { v: (a.rates.reviewedShare ?? 0) / 100, s: 'kpiValuePct' }, 'من الوارد، راجعه فريق الجهة.'],
      ['نسبة الحل من المنشور', { v: (a.rates.closedOfPublished ?? 0) / 100, s: 'kpiValuePct' }, 'كم من المشكلات الموثّقة حُلّ فعلاً.'],
      ['الوسيط حتى المراجعة', { v: duration(a.timing.medianHoursToReview), s: 'kpiValue' }, 'نصف البلاغات رُوجعت خلال هذه المدة أو أقل.'],
      ['90% رُوجعت خلال', { v: duration(a.timing.p90HoursToReview), s: 'kpiValue' }, 'أبطأ 10% من البلاغات احتاجت أكثر من ذلك.'],
      ['الوسيط حتى الحل', { v: duration(a.timing.medianHoursToClose), s: 'kpiValue' }, 'من لحظة الإبلاغ حتى الإغلاق.'],
      ['متوسط تقييم المُبلّغين', { v: a.satisfaction.avgRating ?? '—', s: a.satisfaction.avgRating === null ? 'kpiValue' : 'kpiValueDec' }, `من 5 نجوم، من ${n(a.satisfaction.answers)} تقييم.`],
      ['اتفاق الذكاء الاصطناعي مع المراجع', { v: a.ai?.agreementRate === null || !a.ai ? '—' : a.ai.agreementRate / 100, s: a.ai?.agreementRate === null || !a.ai ? 'kpiValue' : 'kpiValuePct' }, 'أول تصنيف اقترحه Gemini مقابل التصنيف النهائي.'],
    ];
    const statuses = (Object.keys(STATUS) as ReportStatus[]);
    const statusTotal = statuses.reduce((s, k) => s + a.byStatus[k], 0);
    const firstData = rows.length + 1; // Excel row number of the status table's header (= 0-based index of its first data row)
    kpis.forEach(([label, value, note], i) => {
      const row: Row = [{ v: label, s: 'kpiLabel' }, value, { v: note, s: 'kpiNote' }];
      if (i === 0) row.push(null, ...hdr('الحالة', 'العدد', 'النسبة'));
      else if (i <= statuses.length) {
        const st = statuses[i - 1];
        const r = rows.length; // this row
        row.push(null, { v: STATUS[st][0], s: 'text' }, { v: a.byStatus[st], s: 'int' },
          { f: `IF(SUM($F$${firstData + 1}:$F$${firstData + statuses.length})=0,0,F${r + 1}/SUM($F$${firstData + 1}:$F$${firstData + statuses.length}))`, v: share(a.byStatus[st], statusTotal), s: 'pct' });
      } else if (i === statuses.length + 1) {
        row.push(null, { v: 'المجموع', s: 'totalLabel' }, { f: `SUM(F${firstData + 1}:F${firstData + statuses.length})`, v: statusTotal, s: 'totalInt' }, { v: statusTotal ? 1 : 0, s: 'totalPct' });
      }
      rows.push(row);
    });
    const rowHeights: Record<number, number> = {};
    for (let r = firstData - 1; r < firstData - 1 + kpis.length; r++) rowHeights[r] = 30;
    rows.push([], [{ v: 'الخلاصة في سطور', s: 'section' }, { v: '', s: 'section' }, { v: '', s: 'section' }]);
    for (const f of findings(a)) {
      rowHeights[rows.length] = 34;
      merges.push(`A${rows.length + 1}:C${rows.length + 1}`);
      rows.push([{ v: `•  ${f}`, s: 'insight' }, { v: '', s: 'insight' }, { v: '', s: 'insight' }]);
    }
    sheets.push({
      name: S, tabColor: '1C4F39', cols: [30, 16, 46, 3, 16, 10, 10, 10, 10, 10, 10], rows, merges, rowHeights, landscape: true, onePage: true,
      charts: statusTotal ? [{
        type: 'doughnut', title: 'توزيع البلاغات حسب الحالة',
        from: [4, firstData + statuses.length + 2], to: [11, Math.max(rows.length, firstData + kpis.length + 6)],
        categories: { ref: sheetRange(S, 4, firstData, 4, firstData + statuses.length - 1), values: statuses.map((s) => STATUS[s][0]) },
        series: [{ name: 'العدد', ref: sheetRange(S, 5, firstData, 5, firstData + statuses.length - 1), values: statuses.map((s) => a.byStatus[s]), color: GREEN }],
        pointColors: statuses.map((s) => STATUS[s][1]),
        numFmt: '#,##0;;', // no "0" labels on empty slices
      }] : [],
    });
  }

  // ── 2. Over time ──
  {
    const S = 'عبر الزمن';
    const unit = a.range.bucket === 'day' ? 'يوم' : a.range.bucket === 'week' ? 'أسبوع (يبدأ السبت)' : 'شهر';
    const { rows, merges } = head('الوارد مقابل ما رُوجع عبر الزمن', `كل صف = ${unit}. «التراكم» يزيد حين يصل أكثر مما يُراجَع: علامة على ضغط العمل.`, 6);
    rows.push(hdr('الفترة', 'وصلت', 'رُوجعت', 'التراكم'));
    const top = rows.length;
    a.series.forEach((p, i) => {
      const r = rows.length + 1;
      rows.push([{ v: periodLabel(p.start, a.range.bucket), s: 'textBold' }, { v: p.received, s: 'int' }, { v: p.reviewed, s: 'int' },
        { f: `SUM($B$${top + 1}:B${r})-SUM($C$${top + 1}:C${r})`, v: a.series.slice(0, i + 1).reduce((s, x) => s + x.received - x.reviewed, 0), s: 'int' }]);
    });
    const last = rows.length - 1;
    rows.push([{ v: 'المجموع', s: 'totalLabel' }, { f: `SUM(B${top + 1}:B${last + 1})`, v: t.received, s: 'totalInt' }, { f: `SUM(C${top + 1}:C${last + 1})`, s: 'totalInt' }, { v: '', s: 'totalLabel' }]);
    sheets.push({
      name: S, tabColor: BLUE, cols: [16, 12, 12, 12, 3], rows, merges, freeze: `A${top + 1}`, landscape: true,
      dataBars: [{ ref: `B${top + 1}:B${last + 1}`, color: '9CCFB4' }],
      charts: a.series.length ? [{
        type: 'line', title: 'وصلت مقابل رُوجعت',
        from: [5, 3], to: [17, 24],
        categories: { ref: sheetRange(S, 0, top, 0, last), values: a.series.map((p) => periodLabel(p.start, a.range.bucket)) },
        series: [
          { name: 'وصلت', nameRef: sheetRange(S, 1, top - 1, 1, top - 1), ref: sheetRange(S, 1, top, 1, last), values: a.series.map((p) => p.received), color: GREEN },
          { name: 'رُوجعت', nameRef: sheetRange(S, 2, top - 1, 2, top - 1), ref: sheetRange(S, 2, top, 2, last), values: a.series.map((p) => p.reviewed), color: BLUE },
        ],
      }] : [],
    });
  }

  // ── 3. Categories ──
  {
    const S = 'أنواع المشكلات';
    const { rows, merges } = head('البلاغات حسب نوع المشكلة', 'مرتبة من الأكثر إلى الأقل. «نسبة الحل» = ما أُغلق من بلاغات هذا النوع.', 6);
    rows.push(hdr('النوع', 'العدد', 'من المجموع', 'بانتظار المراجعة', 'حُلّت', 'نسبة الحل'));
    const top = rows.length;
    for (const c of a.byCategory) {
      const r = rows.length + 1;
      rows.push([{ v: c.nameAr, s: 'textBold' }, { v: c.count, s: 'int' }, { f: `B${r}/SUM($B$${top + 1}:$B$${top + a.byCategory.length})`, v: share(c.count, t.received), s: 'pct' },
        { v: c.open, s: 'int' }, { v: c.closed, s: 'int' }, { f: `IF(B${r}=0,0,E${r}/B${r})`, v: share(c.closed, c.count), s: 'pct' }]);
    }
    const last = rows.length - 1;
    if (a.byCategory.length) rows.push([{ v: 'المجموع', s: 'totalLabel' }, { f: `SUM(B${top + 1}:B${last + 1})`, v: t.received, s: 'totalInt' }, { v: 1, s: 'totalPct' }, { f: `SUM(D${top + 1}:D${last + 1})`, s: 'totalInt' }, { f: `SUM(E${top + 1}:E${last + 1})`, s: 'totalInt' }, { v: '', s: 'totalLabel' }]);
    sheets.push({
      name: S, tabColor: 'D97706', cols: [26, 10, 12, 16, 10, 12, 3], rows, merges, freeze: `A${top + 1}`, landscape: true,
      dataBars: a.byCategory.length ? [{ ref: `C${top + 1}:C${last + 1}`, color: '9CCFB4' }, { ref: `F${top + 1}:F${last + 1}`, color: 'A8C8F0' }] : [],
      charts: a.byCategory.length ? [{
        type: 'bar', title: 'عدد البلاغات لكل نوع',
        from: [7, 3], to: [16, Math.max(22, 6 + a.byCategory.length * 2)],
        categories: { ref: sheetRange(S, 0, top, 0, last), values: a.byCategory.map((c) => c.nameAr) },
        series: [{ name: 'العدد', ref: sheetRange(S, 1, top, 1, last), values: a.byCategory.map((c) => c.count), color: GREEN }],
        pointColors: a.byCategory.map((c) => c.color),
      }] : [],
    });
  }

  // ── 4. Areas ──
  {
    const S = 'المناطق';
    const { rows, merges } = head('البلاغات حسب المنطقة', 'المنطقة تحدد الجهة المسؤولة. «خارج المناطق المعرّفة» = بلاغات لا تغطيها أي جهة بعد.', 7);
    rows.push(hdr('المنطقة', 'النوع', 'الجهة المسؤولة', 'العدد', 'بانتظار المراجعة', 'الوسيط حتى المراجعة (ساعة)'));
    const top = rows.length;
    for (const ar of a.byArea) {
      rows.push([{ v: ar.name, s: 'textBold' }, { v: ar.type ? AREA_TYPE[ar.type as keyof typeof AREA_TYPE] ?? ar.type : '—', s: 'muted' },
        { v: ar.organization ?? '—', s: 'muted' }, { v: ar.count, s: 'int' }, { v: ar.open, s: ar.open ? 'warn' : 'int' }, { v: ar.medianHoursToReview ?? '—', s: ar.medianHoursToReview === null ? 'muted' : 'dec' }]);
    }
    const last = rows.length - 1;
    sheets.push({
      name: S, tabColor: '0D9488', cols: [26, 12, 24, 10, 16, 18, 3], rows, merges, freeze: `A${top + 1}`, landscape: true,
      dataBars: a.byArea.length ? [{ ref: `D${top + 1}:D${last + 1}`, color: '9CCFB4' }] : [],
      charts: a.byArea.length ? [{
        type: 'bar', title: 'عدد البلاغات لكل منطقة',
        from: [7, 3], to: [16, Math.max(22, 6 + a.byArea.length * 2)],
        categories: { ref: sheetRange(S, 0, top, 0, last), values: a.byArea.map((x) => x.name) },
        series: [{ name: 'العدد', ref: sheetRange(S, 3, top, 3, last), values: a.byArea.map((x) => x.count), color: '0D9488' }],
      }] : [],
    });
  }

  // ── 5. Severity ──
  {
    const S = 'الخطورة';
    const { rows, merges } = head('البلاغات حسب الخطورة', 'تقدير الذكاء الاصطناعي، أو تصحيح المراجع إن عدّله.', 4);
    rows.push(hdr('الخطورة', 'العدد', 'من المجموع'));
    const top = rows.length;
    const keys = ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW'] as const;
    const sevTotal = keys.reduce((s, k) => s + a.bySeverity[k], 0);
    for (const k of keys) {
      const r = rows.length + 1;
      rows.push([{ v: SEVERITY[k][0], s: 'textBold' }, { v: a.bySeverity[k], s: 'int' }, { f: `IF(SUM($B$${top + 1}:$B$${top + 4})=0,0,B${r}/SUM($B$${top + 1}:$B$${top + 4}))`, v: share(a.bySeverity[k], sevTotal), s: 'pct' }]);
    }
    sheets.push({
      name: S, tabColor: 'B91C1C', cols: [18, 10, 12, 3], rows, merges,
      charts: [{
        type: 'column', title: 'الخطورة', from: [4, 3], to: [12, 20],
        categories: { ref: sheetRange(S, 0, top, 0, top + 3), values: keys.map((k) => SEVERITY[k][0]) },
        series: [{ name: 'العدد', ref: sheetRange(S, 1, top, 1, top + 3), values: keys.map((k) => a.bySeverity[k]), color: GREEN }],
        pointColors: keys.map((k) => SEVERITY[k][1]),
      }],
    });
  }

  // ── 6. Reviewers ──
  if (a.reviewers) {
    const S = 'المراجعون';
    const { rows, merges } = head('نشاط المراجعين', 'كل تغيير حالة قام به المراجع في هذه الفترة.', 5);
    rows.push(hdr('المراجع', 'كل الإجراءات', 'وثّق', 'رفض', 'نسبة التوثيق'));
    const top = rows.length;
    for (const rv of a.reviewers) {
      const r = rows.length + 1;
      rows.push([{ v: rv.name, s: 'textBold' }, { v: rv.actions, s: 'int' }, { v: rv.verified, s: 'good' }, { v: rv.rejected, s: rv.rejected ? 'bad' : 'int' },
        { f: `IF(C${r}+D${r}=0,0,C${r}/(C${r}+D${r}))`, v: share(rv.verified, rv.verified + rv.rejected), s: 'pct' }]);
    }
    const last = rows.length - 1;
    if (!a.reviewers.length) rows.push([{ v: 'لا إجراءات في هذه الفترة.', s: 'note' }]);
    sheets.push({
      name: S, tabColor: '8B5CF6', cols: [24, 14, 10, 10, 14, 3], rows, merges, freeze: `A${top + 1}`, landscape: true,
      charts: a.reviewers.length ? [{
        type: 'bar', title: 'التوثيق والرفض لكل مراجع', from: [6, 3], to: [15, Math.max(20, 6 + a.reviewers.length * 2)],
        categories: { ref: sheetRange(S, 0, top, 0, last), values: a.reviewers.map((x) => x.name) },
        series: [
          { name: 'وثّق', nameRef: sheetRange(S, 2, top - 1, 2, top - 1), ref: sheetRange(S, 2, top, 2, last), values: a.reviewers.map((x) => x.verified), color: GREEN },
          { name: 'رفض', nameRef: sheetRange(S, 3, top - 1, 3, top - 1), ref: sheetRange(S, 3, top, 3, last), values: a.reviewers.map((x) => x.rejected), color: 'EF4444' },
        ],
      }] : [],
    });
  }

  // ── 7. AI ──
  if (a.ai) {
    const S = 'الذكاء الاصطناعي';
    const ai = a.ai;
    const { rows, merges } = head('دقة الذكاء الاصطناعي في الواقع', 'مقارنة أول تصنيف اقترحه Gemini بالتصنيف النهائي في البلاغات التي وثّقها المراجعون.', 3);
    rows.push(hdr('المقياس', 'القيمة', 'معناه'));
    const metric = (label: string, value: Cell, note: string): Row => [{ v: label, s: 'kpiLabel' }, value, { v: note, s: 'kpiNote' }];
    rows.push(
      metric('اتفاق مع المراجع', ai.agreementRate === null ? { v: '—', s: 'kpiValue' } : { v: ai.agreementRate / 100, s: 'kpiValuePct' }, `من ${n(ai.checkedByReviewers)} بلاغاً موثّقاً.`),
      metric('متوسط ثقة النموذج', ai.avgConfidence === null ? { v: '—', s: 'kpiValue' } : { v: ai.avgConfidence, s: 'kpiValuePct' }, 'كم كان النموذج واثقاً من اقتراحه في المتوسط.'),
      metric('فشل التحليل', ai.failureRate === null ? { v: '—', s: 'kpiValue' } : { v: ai.failureRate / 100, s: 'kpiValuePct' }, `${n(ai.failed)} من ${n(ai.analyses)} محاولة (انقطاع أو حد الاستخدام).`),
      metric('زمن التحليل (وسيط)', ai.medianLatencyMs === null ? { v: '—', s: 'kpiValue' } : { v: Math.round(ai.medianLatencyMs / 100) / 10, s: 'kpiValueDec' }, 'بالثواني، من إرسال الصورة حتى وصول الاقتراح.'),
    );
    rows.push([], [{ v: 'أكثر التصحيحات', s: 'section' }, { v: '', s: 'section' }, { v: '', s: 'section' }], hdr('اقترح الذكاء الاصطناعي', 'صحّحه المراجع إلى', 'عدد المرات'));
    if (!ai.topMistakes.length) rows.push([{ v: 'لا تصحيحات في هذه الفترة.', s: 'note' }]);
    for (const m of ai.topMistakes) rows.push([{ v: m.fromName, s: 'text' }, { v: m.toName, s: 'textBold' }, { v: m.count, s: 'int' }]);
    sheets.push({ name: S, tabColor: '7C3AED', cols: [30, 22, 50], rows, merges, rowHeights: { 4: 30, 5: 30, 6: 30, 7: 30 } });
  }

  // ── 8. All reports ──
  {
    const S = 'البلاغات';
    const list = await prisma.report.findMany({
      where: { AND: [scope, { createdAt: { gte: range.from, lte: range.to } }] },
      orderBy: { createdAt: 'desc' },
      select: {
        reference: true, createdAt: true, status: true, severity: true, priorityScore: true, priorityLevel: true, summary: true, description: true,
        latitude: true, longitude: true, confirmationsCount: true, reviewedAt: true, closedAt: true, closeReason: true, reopenCount: true,
        category: { select: { nameAr: true } },
        area: { select: { name: true, type: true, organization: { select: { name: true } } } },
      },
    });
    const header = ['الرقم', 'تاريخ الإرسال', 'الحالة', 'النوع', 'الخطورة', 'الأولوية', 'درجة الأولوية', 'المنطقة', 'نوع المنطقة', 'الجهة',
      'التأكيدات', 'ساعات حتى المراجعة', 'ساعات حتى الحل', 'أُعيد فتحه', 'سبب الإغلاق / الرفض', 'الملخص', 'خط العرض', 'خط الطول'];
    const rows: Row[] = [hdr(...header)];
    const hoursBetween = (a1: Date, b: Date | null) => (b ? Math.round(((b.getTime() - a1.getTime()) / 3_600_000) * 10) / 10 : null);
    for (const r of list) {
      const sev = r.severity ? SEVERITY[r.severity] : null;
      rows.push([
        { v: r.reference, s: 'textBold' }, { v: r.createdAt, s: 'datetime' },
        { v: STATUS[r.status][0], s: r.status === 'CLOSED' ? 'good' : r.status === 'REJECTED' ? 'bad' : r.status === 'NEW' || r.status === 'UNDER_REVIEW' ? 'warn' : 'text' },
        { v: r.category?.nameAr ?? 'بانتظار التصنيف', s: 'text' },
        { v: sev?.[0] ?? '—', s: r.severity === 'CRITICAL' || r.severity === 'HIGH' ? 'bad' : 'text' },
        { v: PRIORITY[r.priorityLevel], s: 'text' }, { v: r.priorityScore, s: 'int' },
        { v: r.area?.name ?? 'خارج المناطق', s: 'text' }, { v: r.area ? AREA_TYPE[r.area.type] : '—', s: 'muted' }, { v: r.area?.organization?.name ?? '—', s: 'muted' },
        { v: r.confirmationsCount, s: 'int' }, { v: hoursBetween(r.createdAt, r.reviewedAt), s: 'dec' }, { v: hoursBetween(r.createdAt, r.closedAt), s: 'dec' },
        { v: r.reopenCount ? `${r.reopenCount} مرة` : '', s: r.reopenCount ? 'warn' : 'text' },
        { v: r.closeReason ?? '', s: 'textWrap' }, { v: r.summary ?? r.description.slice(0, 240), s: 'textWrap' },
        { v: Number(Number(r.latitude).toFixed(6)), s: 'muted' }, { v: Number(Number(r.longitude).toFixed(6)), s: 'muted' },
      ]);
    }
    const last = Math.max(1, rows.length - 1);
    sheets.push({
      name: S, tabColor: '475569', cols: [16, 17, 14, 22, 10, 10, 12, 20, 12, 20, 10, 14, 14, 11, 30, 50, 11, 11], rows,
      freeze: 'B2', autoFilter: `A1:R${last + 1}`, landscape: true,
      dataBars: list.length ? [{ ref: `G2:G${last + 1}`, color: 'F4A261' }] : [],
    });
  }

  // ── 9. Glossary ──
  {
    const S = 'دليل القراءة';
    const { rows, merges } = head('كيف تقرأ هذا الملف', 'معنى كل رقم وعمود. لا يحتوي الملف أي بيانات شخصية عن المُبلّغين.', 2);
    rows.push(hdr('المصطلح', 'المعنى'));
    const terms: [string, string][] = [
      ['الحالات', 'جديد ← قيد المراجعة ← موثّق (منشور) ← قيد المعالجة ← مغلق. أو: مرفوض / مكرر.'],
      ['الوسيط', 'القيمة التي نصف البلاغات أقل منها ونصفها أكثر. أدق من المتوسط لأن بلاغاً واحداً متأخراً جداً لا يشوّهه.'],
      ['90% خلال', 'المدة التي رُوجع خلالها 90% من البلاغات: تكشف البلاغات المنسية.'],
      ['التراكم', 'الفرق المتراكم بين ما وصل وما رُوجع. إن ظل يرتفع فالفريق يحتاج دعماً.'],
      ['درجة الأولوية', 'من 0 إلى 100: الخطورة، ونوع المشكلة، وعدد التأكيدات، والحداثة، وحساسية المكان (مواقع النزوح أعلى).'],
      ['التأكيدات', 'سكان آخرون ضغطوا «أرى المشكلة نفسها» بدل إرسال بلاغ مكرر.'],
      ['أُعيد فتحه', 'قال صاحب البلاغ بعد الإغلاق إن المشكلة لم تُحل، فرجع البلاغ إلى «قيد المعالجة».'],
      ['اتفاق الذكاء الاصطناعي', 'كم مرة طابق أول تصنيف اقترحه Gemini التصنيف النهائي الذي اعتمده المراجع.'],
      ['الموقع', 'خط العرض والطول الدقيقان للمراجعين فقط. لا تنشر هذا الملف للعامة.'],
      ['تحديث الأرقام', 'الجداول مرتبطة بالرسوم: إن عدّلت رقماً تتحدث الرسوم والنسب تلقائياً.'],
    ];
    const rowHeights: Record<number, number> = {};
    for (const [k, v] of terms) { rowHeights[rows.length] = 36; rows.push([{ v: k, s: 'kpiLabel' }, { v: v, s: 'textWrap' }]); }
    sheets.push({ name: S, tabColor: '6B7280', cols: [24, 90], rows, merges, rowHeights });
  }

  return { buffer: buildXlsx(sheets, { title: `تقرير ${scopeName}` }), rows: t.received };
}

export function sendXlsx(res: import('express').Response, filename: string, buffer: Buffer) {
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.setHeader('Cache-Control', 'no-store');
  res.send(buffer);
}
