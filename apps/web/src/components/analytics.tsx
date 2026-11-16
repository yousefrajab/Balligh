/** The statistics layout shared by the public stats page, organization reports and admin analytics. */
import type { ReportStatus, Severity } from '@balligh/shared';
import { Bot, CheckCircle2, Clock, Download, FileSpreadsheet, FileText, Inbox, Printer, ShieldX, ThumbsUp, Users } from 'lucide-react';
import { Link, useSearchParams } from 'react-router';
import { dateFormat, numberFormat, t, tr, categoryName } from '../i18n';
import { BarList, DataTable, LineChart } from './charts';
import { StatusBadge } from './report';
import { buttonClass, Card, cx, StatTile } from './ui';

export type Analytics = {
  range: { from: string; to: string; bucket: 'day' | 'week' | 'month' };
  totals: { received: number; open: number; published: number; closed: number; rejected: number; duplicates: number; confirmations: number };
  rates: { reviewedShare: number | null; rejectedShare: number | null; closedOfPublished: number | null };
  timing: { medianHoursToReview: number | null; p90HoursToReview: number | null; medianHoursToClose: number | null };
  series: { start: string; received: number; reviewed: number }[];
  byStatus: Record<ReportStatus, number>;
  bySeverity: Record<Severity, number>;
  byCategory: { code: string; nameAr: string; color: string; count: number; open: number; closed: number }[];
  byArea: { id: number | null; name: string; type: string | null; organization: string | null; count: number; open: number; medianHoursToReview: number | null }[];
  ai?: {
    analyses: number; failed: number; failureRate: number | null; avgConfidence: number | null; medianLatencyMs: number | null;
    checkedByReviewers: number; agreementRate: number | null; topMistakes: { from: string; to: string; fromName: string; toName: string; count: number }[];
  };
  reviewers?: { name: string; actions: number; verified: number; rejected: number }[];
  /** What reporters answered after closing (in this period). */
  satisfaction?: { answers: number; confirmedFixed: number; reopened: number; avgRating: number | null };
};

export const hours = (h: number | null) =>
  h === null ? null : h < 1 ? tr('{0} د', numberFormat.format(Math.round(h * 60))) : h < 48 ? tr('{0} س', numberFormat.format(h)) : tr('{0} يوم', numberFormat.format(Math.round(h / 24)));
const pct = (v: number | null) => (v === null ? null : `${numberFormat.format(v)}%`);

// ───────── Range picker (kept in the URL) ─────────

const PRESETS = [{ days: 7, label: tr('7 أيام') }, { days: 30, label: tr('30 يوماً') }, { days: 90, label: tr('90 يوماً') }, { days: 365, label: tr('سنة') }];
const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export function useRange() {
  const [params, setParams] = useSearchParams();
  const days = Number(params.get('days') ?? 90);
  const from = params.get('from') ?? iso(new Date(Date.now() - (days - 1) * 86_400_000));
  const to = params.get('to') ?? iso(new Date());
  const query = `from=${from}&to=${to}`;
  const set = (changes: Record<string, string | null>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(changes)) { if (v) next.set(k, v); else next.delete(k); }
    setParams(next, { replace: true });
  };
  return { from, to, days: params.get('from') ? null : days, query, set };
}

export function RangePicker({ range }: { range: ReturnType<typeof useRange> }) {
  return (
    <div className="no-print flex flex-wrap items-center gap-2">
      <div className="inline-flex rounded-xl bg-surface-2 p-1" role="group" aria-label={tr('الفترة')}>
        {PRESETS.map((p) => (
          <button key={p.days} type="button" aria-pressed={range.days === p.days} onClick={() => range.set({ days: String(p.days), from: null, to: null })}
            className={cx('rounded-lg px-3 py-1 text-sm', range.days === p.days ? 'bg-surface font-semibold shadow-sm' : 'text-ink-2')}>{p.label}</button>
        ))}
      </div>
      <label className="text-sm text-ink-2">{tr('من')}{' '}<input type="date" value={range.from} max={range.to} onChange={(e) => e.target.value && range.set({ from: e.target.value, to: range.to, days: null })}
        className="h-9 rounded-lg border border-line bg-surface px-2" /></label>
      <label className="text-sm text-ink-2">{tr('إلى')}{' '}<input type="date" value={range.to} min={range.from} onChange={(e) => e.target.value && range.set({ to: e.target.value, from: range.from, days: null })}
        className="h-9 rounded-lg border border-line bg-surface px-2" /></label>
    </div>
  );
}

/**
 * Export: the illustrated A4 report (print / save as PDF), the Excel workbook with native charts,
 * and the raw CSV for people who want to analyse the data themselves.
 */
export function ExportButtons({ reportHref, xlsxHref, csvHref }: { reportHref?: string; xlsxHref?: string; csvHref?: string }) {
  return (
    <div className="no-print flex flex-wrap items-center gap-2">
      {reportHref
        ? <Link to={reportHref} className={buttonClass('primary', 'sm')}><FileText className="size-4" />{' '}{tr('التقرير المصوّر (PDF)')}</Link>
        : <button type="button" onClick={() => window.print()} className={buttonClass('secondary', 'sm')}><Printer className="size-4" />{' '}{tr('طباعة / PDF')}</button>}
      {xlsxHref && <a href={xlsxHref} className={buttonClass('secondary', 'sm')} download><FileSpreadsheet className="size-4" />{' '}{tr('Excel مع رسوم بيانية')}</a>}
      {csvHref && <a href={csvHref} className="px-1 text-xs text-muted underline-offset-4 hover:underline" download title={tr('بيانات خام بلا تنسيق، لبرامج التحليل')}><Download className="inline size-3.5" />{' '}{tr('CSV خام')}</a>}
    </div>
  );
}

export function PrintHeading({ title, data }: { title: string; data: Analytics }) {
  return (
    <div className="print-only mb-4 border-b border-line pb-3">
      <p className="text-sm">{tr('منصة بلّغ · تقرير مولَّد في')}{' '}{dateFormat.format(new Date())}</p>
      <h1 className="text-2xl font-bold">{title}</h1>
      <p className="text-sm">{tr('الفترة:')}{' '}{dateFormat.format(new Date(data.range.from))} – {dateFormat.format(new Date(data.range.to))}</p>
    </div>
  );
}

// ───────── The layout ─────────

export function AnalyticsView({ data, staff = false, showOrganization = false }: { data: Analytics; staff?: boolean; showOrganization?: boolean }) {
  const totalStatus = Object.values(data.byStatus).reduce((a, b) => a + b, 0);
  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatTile Icon={Inbox} label={staff ? tr('بلاغات وصلت') : tr('بلاغات منشورة')} value={data.totals.received}
          hint={data.totals.confirmations ? tr('{0} تأكيد من السكان', numberFormat.format(data.totals.confirmations)) : undefined} />
        {staff
          ? <StatTile Icon={Clock} label={tr('الوسيط حتى المراجعة')} value={hours(data.timing.medianHoursToReview)} tone="amber"
              hint={data.timing.p90HoursToReview !== null ? tr('90% خلال {0}', hours(data.timing.p90HoursToReview)) : undefined} />
          : <StatTile Icon={CheckCircle2} label={tr('موثّقة')} value={data.byStatus.VERIFIED} tone="emerald" />}
        <StatTile Icon={CheckCircle2} label={tr('عولجت وأُغلقت')} value={data.totals.closed} tone="emerald"
          hint={data.timing.medianHoursToClose !== null ? tr('الوسيط {0} حتى الإغلاق', hours(data.timing.medianHoursToClose)) : undefined} />
        {staff
          ? <StatTile Icon={ShieldX} label={tr('مرفوضة')} value={data.totals.rejected} tone="red" hint={pct(data.rates.rejectedShare) ? tr('{0} من الوارد', pct(data.rates.rejectedShare)) : undefined} />
          : <StatTile Icon={Clock} label={tr('الوسيط حتى المراجعة')} value={hours(data.timing.medianHoursToReview)} tone="amber" />}
      </div>

      <Card className="print-avoid-break">
        <LineChart title={staff ? tr('الوارد مقابل ما رُوجع') : tr('البلاغات المنشورة عبر الزمن')} bucket={data.range.bucket} data={data.series}
          series={staff
            ? [{ key: 'received', label: tr('وصلت'), color: 'var(--chart-1)' }, { key: 'reviewed', label: tr('رُوجعت'), color: 'var(--chart-2)' }]
            : [{ key: 'received', label: tr('منشورة'), color: 'var(--chart-1)' }]} />
        {staff && <p className="mt-2 text-xs text-muted">{tr('حين يعلو خط «وصلت» على «رُوجعت» لفترة، يتراكم العمل على الفريق.')}</p>}
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card className="print-avoid-break">
          <BarList title={tr('حسب نوع المشكلة')}
            rows={data.byCategory.map((c) => ({ key: c.code, label: categoryName(c), marker: c.color, value: c.count, detail: tr('{0} مفتوحة · {1} أُغلقت', numberFormat.format(c.open), numberFormat.format(c.closed)) }))} />
        </Card>
        <Card className="print-avoid-break">
          <BarList title={tr('حسب المنطقة')}
            rows={data.byArea.map((a) => ({
              key: String(a.id ?? 'none'),
              label: <>{a.name}{showOrganization && a.organization ? <span className="text-xs text-muted"> · {a.organization}</span> : null}</>,
              value: a.count,
              detail: [a.type ? t(`areaTypes.${a.type}`) : null, staff ? tr('{0} مفتوحة', numberFormat.format(a.open)) : null, a.medianHoursToReview !== null ? tr('مراجعة خلال {0}', hours(a.medianHoursToReview)) : null].filter(Boolean).join(' · '),
            }))} />
        </Card>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        {staff && (
          <Card className="print-avoid-break">
            <h3 className="mb-3 font-semibold">{tr('حسب الحالة')}</h3>
            <DataTable head={[tr('الحالة'), tr('العدد'), tr('النسبة')]}
              rows={(Object.keys(data.byStatus) as ReportStatus[]).map((s) => [<StatusBadge key={s} status={s} />, numberFormat.format(data.byStatus[s]),
                totalStatus ? `${numberFormat.format(Math.round((data.byStatus[s] / totalStatus) * 100))}%` : '—'])} />
          </Card>
        )}
        <Card className="print-avoid-break">
          <BarList title={tr('حسب الخطورة (تقدير الذكاء الاصطناعي أو المراجع)')} color="var(--chart-2)"
            rows={(['CRITICAL', 'HIGH', 'MEDIUM', 'LOW'] as Severity[]).map((s) => ({ key: s, label: t(`severity.${s}`), value: data.bySeverity[s] }))} />
        </Card>

        {data.reviewers && (
          <Card className="print-avoid-break">
            <h3 className="mb-3 flex items-center gap-2 font-semibold"><Users className="size-4 text-brand-600" />{' '}{tr('نشاط المراجعين')}</h3>
            {data.reviewers.length === 0 ? <p className="text-sm text-muted">{tr('لا إجراءات في هذه الفترة.')}</p> : (
              <DataTable head={[tr('المراجع'), tr('إجراءات'), tr('توثيق'), tr('رفض')]}
                rows={data.reviewers.map((r) => [r.name, numberFormat.format(r.actions), numberFormat.format(r.verified), numberFormat.format(r.rejected)])} />
            )}
          </Card>
        )}

        {data.satisfaction && data.satisfaction.answers > 0 && (
          <Card className="print-avoid-break">
            <h3 className="mb-1 flex items-center gap-2 font-semibold"><ThumbsUp className="size-4 text-brand-600" />{' '}{tr('رضا المُبلّغين عن الحل')}</h3>
            <p className="mb-3 text-xs text-muted">{tr('ما قاله أصحاب البلاغات بعد إغلاقها: هل حُلّت فعلاً؟')}</p>
            <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
              <Metric label={tr('متوسط التقييم')} value={data.satisfaction.avgRating === null ? null : tr('{0} من 5', numberFormat.format(data.satisfaction.avgRating))} />
              <Metric label={tr('أكّدوا الحل')} value={numberFormat.format(data.satisfaction.confirmedFixed)} />
              <Metric label={tr('أعادوا فتح البلاغ')} value={numberFormat.format(data.satisfaction.reopened)} />
              <Metric label={tr('نسبة الحل المؤكَّد')} value={`${numberFormat.format(Math.round((data.satisfaction.confirmedFixed / data.satisfaction.answers) * 100))}%`} />
            </dl>
          </Card>
        )}
        {data.ai && (
          <Card className="print-avoid-break">
            <h3 className="mb-1 flex items-center gap-2 font-semibold"><Bot className="size-4 text-brand-600" />{' '}{tr('دقة الذكاء الاصطناعي في الواقع')}</h3>
            <p className="mb-3 text-xs text-muted">{tr('مقارنة أول تصنيف اقترحه Gemini بالتصنيف النهائي في البلاغات التي وثّقها المراجعون.')}</p>
            <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
              <Metric label={tr('اتفاق مع المراجع')} value={pct(data.ai.agreementRate)} hint={tr('من {0} بلاغ', numberFormat.format(data.ai.checkedByReviewers))} />
              <Metric label={tr('متوسط الثقة')} value={data.ai.avgConfidence === null ? null : `${numberFormat.format(Math.round(data.ai.avgConfidence * 100))}%`} />
              <Metric label={tr('فشل التحليل')} value={pct(data.ai.failureRate)} hint={tr('{0} من {1}', numberFormat.format(data.ai.failed), numberFormat.format(data.ai.analyses))} />
              <Metric label={tr('زمن التحليل (وسيط)')} value={data.ai.medianLatencyMs === null ? null : tr('{0} ث', numberFormat.format(Math.round(data.ai.medianLatencyMs / 100) / 10))} />
            </dl>
            {data.ai.topMistakes.length > 0 && (
              <>
                <p className="mt-4 mb-1 text-sm font-medium">{tr('أكثر التصحيحات')}</p>
                <ul className="space-y-1 text-sm text-ink-2">
                  {data.ai.topMistakes.map((m) => (
                    <li key={`${m.from}-${m.to}`}>{tr('اقترح «{0}» وصحّحه المراجع إلى «{1}»', m.fromName, m.toName)} · {numberFormat.format(m.count)}</li>
                  ))}
                </ul>
              </>
            )}
          </Card>
        )}
      </div>
    </div>
  );
}

function Metric({ label, value, hint }: { label: string; value: string | null; hint?: string }) {
  return (
    <div className="rounded-xl bg-surface-2 p-3">
      <dt className="text-xs text-muted">{label}</dt>
      <dd className="text-lg font-bold tabular-nums">{value ?? '—'}</dd>
      {hint && <dd className="text-xs text-muted">{hint}</dd>}
    </div>
  );
}
