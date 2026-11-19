/**
 * The team's dashboard (reviewers and organization admins; read-only oversight for system admins):
 * the whole report cycle at a glance — every stage has its number and opens exactly its reports — then
 * how well the team is doing (speed, resolution, satisfaction), what needs attention now, where, and
 * what happened lately.
 */
import type { ReportStatus } from '@balligh/shared';
import { useQuery } from '@tanstack/react-query';
import {
  Activity, AlertTriangle, ArrowLeft, CheckCircle2, ChevronLeft, ClipboardCheck, Copy, FileSearch, HeartPulse, Hourglass, Map as MapIcon, Star,
  Timer, Wrench, type LucideIcon,
} from 'lucide-react';
import { Link } from 'react-router';
import { useSession } from '../../auth/session';
import { BarList, DonutChart, LineChart } from '../../components/charts';
import { CategoryIcon } from '../../components/categoryIcon';
import { CategoryChip, PriorityBadge, StatusBadge } from '../../components/report';
import { Alert, Card, cx } from '../../components/ui';
import { get } from '../../lib/api';
import { STATUS_HEX, timeAgo } from '../../lib/reports';
import type { QueuePage, ReviewStats } from '../../lib/review';
import { categoryName, errorText, numberFormat, t, tr } from '../../i18n';

const STAGES: { key: string; statuses: ReportStatus[]; label: () => string; hint: () => string; Icon: LucideIcon; to: string; tone: string }[] = [
  { key: 'waiting', statuses: ['NEW', 'UNDER_REVIEW'], label: () => tr('بانتظار المراجعة'), hint: () => tr('وصلت ولم تُوثّق بعد'), Icon: Hourglass, to: '/app/review', tone: 'amber' },
  { key: 'verified', statuses: ['VERIFIED'], label: () => tr('موثّقة'), hint: () => tr('منشورة، لم يبدأ العمل'), Icon: FileSearch, to: '/app/review?status=VERIFIED', tone: 'sky' },
  { key: 'working', statuses: ['IN_PROGRESS'], label: () => tr('قيد المعالجة'), hint: () => tr('الفريق يعمل عليها'), Icon: Wrench, to: '/app/review?status=IN_PROGRESS', tone: 'violet' },
  { key: 'resolved', statuses: ['CLOSED'], label: () => tr('تم حلّها'), hint: () => tr('مغلقة نهائياً'), Icon: CheckCircle2, to: '/app/review?status=CLOSED', tone: 'emerald' },
];
const TONE: Record<string, string> = {
  amber: 'bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300',
  sky: 'bg-sky-50 text-sky-700 dark:bg-sky-950/40 dark:text-sky-300',
  violet: 'bg-violet-50 text-violet-700 dark:bg-violet-950/40 dark:text-violet-300',
  emerald: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300',
};

const hoursLabel = (h: number | null) => (h === null ? '—' : h < 24 ? tr('{0} ساعة', numberFormat.format(h)) : tr('{0} يوم', numberFormat.format(Math.round((h / 24) * 10) / 10)));

export function ReviewerPanel() {
  const { isAdmin, user } = useSession();
  const overseeing = isAdmin && !user!.memberships.length;
  const stats = useQuery({ queryKey: ['review', 'stats'], queryFn: () => get<ReviewStats>('/review/stats') });
  const top = useQuery({ queryKey: ['review', 'queue', 'dashboard'], queryFn: () => get<QueuePage>('/review/reports?open=true&pageSize=4') });
  const s = stats.data;
  const c = s?.countsByStatus ?? {};
  const count = (sts: ReportStatus[]) => sts.reduce((n, st) => n + (c[st] ?? 0), 0);

  return (
    <section className="mb-10 space-y-6" aria-labelledby="review-panel">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 id="review-panel" className="text-xl font-semibold">{overseeing ? tr('الإشراف على البلاغات') : tr('عمل الفريق')}</h2>
          {s && <p className="mt-1 text-sm text-muted">{tr('وصل اليوم {0} بلاغ جديد إلى مناطقك.', numberFormat.format(s.newToday))}</p>}
        </div>
        <div className="flex flex-wrap gap-2 text-sm">
          <Link to="/app/review" className="inline-flex items-center gap-1.5 rounded-xl border border-line bg-surface px-3 py-2 font-medium hover:bg-surface-2"><ClipboardCheck className="size-4" />{' '}{tr('قائمة المراجعة')}</Link>
          <Link to="/app/review/map" className="inline-flex items-center gap-1.5 rounded-xl border border-line bg-surface px-3 py-2 font-medium hover:bg-surface-2"><MapIcon className="size-4" />{' '}{tr('خريطة العمليات')}</Link>
        </div>
      </div>
      {stats.isError && <Alert tone="error">{errorText(stats.error)}</Alert>}

      {/* What needs attention now */}
      {s && (s.urgentOpen > 0 || s.openHealthAlerts > 0 || s.pendingDuplicates > 0) && (
        <div className="grid gap-3 md:grid-cols-3">
          {s.urgentOpen > 0 && <Attention to="/app/review" Icon={AlertTriangle} tone="red" text={tr('{0} بلاغ عالي أو عاجل الأولوية بانتظار المراجعة (في أعلى القائمة)', numberFormat.format(s.urgentOpen))} />}
          {s.openHealthAlerts > 0 && <Attention to="/app/review/health" Icon={HeartPulse} tone="red" text={tr('{0} إنذار صحي مفتوح في مناطقك', numberFormat.format(s.openHealthAlerts))} />}
          {s.pendingDuplicates > 0 && <Attention to="/app/review/duplicates" Icon={Copy} tone="amber" text={tr('{0} زوج محتمل التكرار بانتظار قرار', numberFormat.format(s.pendingDuplicates))} />}
        </div>
      )}

      {/* The cycle: every stage, its number, and a door to exactly those reports */}
      <Card className="p-4 sm:p-5">
        <h3 className="mb-4 font-semibold">{tr('دورة البلاغات في مناطقك')}</h3>
        <ol className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {STAGES.map((st, i) => (
            <li key={st.key} className="relative">
              <Link to={st.to} className="group flex h-full flex-col rounded-2xl border border-line bg-surface p-4 transition hover:-translate-y-0.5 hover:shadow-lift">
                <span className="flex items-center justify-between">
                  <span className={cx('flex size-10 items-center justify-center rounded-xl', TONE[st.tone])}><st.Icon className="size-5" /></span>
                  <span className="text-xs font-bold text-muted">{numberFormat.format(i + 1)}</span>
                </span>
                <span className="mt-3 text-3xl font-bold tabular-nums">{s ? numberFormat.format(count(st.statuses)) : '—'}</span>
                <span className="font-medium">{st.label()}</span>
                <span className="mt-0.5 text-xs text-muted">
                  {st.key === 'waiting' && s?.oldestWaiting ? tr('أقدمها منذ {0}', timeAgo(s.oldestWaiting.createdAt).replace(/^قبل /, '')) : st.hint()}
                </span>
                <span className="mt-3 inline-flex items-center gap-1 text-xs font-semibold text-brand-700 opacity-0 transition group-hover:opacity-100 dark:text-brand-300">{tr('افتح')}<ChevronLeft className="flip-ltr size-3.5" /></span>
              </Link>
              {i < STAGES.length - 1 && <ArrowLeft className="flip-ltr absolute -end-3 top-1/2 z-10 hidden size-5 -translate-y-1/2 rounded-full bg-surface text-muted lg:block" aria-hidden />}
            </li>
          ))}
        </ol>
        {s && (c.REJECTED || c.DUPLICATE) ? (
          <p className="mt-3 text-xs text-muted">
            {tr('خارج الدورة:')}{' '}
            <Link to="/app/review?status=REJECTED" className="underline">{tr('{0} مرفوض', numberFormat.format(c.REJECTED ?? 0))}</Link>{' · '}
            <Link to="/app/review?status=DUPLICATE" className="underline">{tr('{0} مكرر', numberFormat.format(c.DUPLICATE ?? 0))}</Link>
          </p>
        ) : null}
      </Card>

      {/* How well the cycle works */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi Icon={Timer} label={tr('متوسط زمن المراجعة')} value={hoursLabel(s?.avgHoursToReview ?? null)} hint={tr('من الوصول إلى التوثيق أو الرفض')} />
        <Kpi Icon={Wrench} label={tr('متوسط زمن الحل')} value={hoursLabel(s?.avgHoursToResolve ?? null)} hint={tr('من الوصول إلى الإغلاق')} />
        <Kpi Icon={CheckCircle2} label={tr('نسبة الحل')} value={s?.resolutionRate == null ? '—' : `${numberFormat.format(s.resolutionRate)}%`} hint={tr('من البلاغات الموثّقة')} />
        <Kpi Icon={Star} label={tr('رضا المُبلّغين')} value={s?.satisfaction?.average ? `${numberFormat.format(s.satisfaction.average)} / 5` : '—'}
          hint={s?.satisfaction ? tr('{0} تقييم · {1} أُعيد فتحه', numberFormat.format(s.satisfaction.ratings), numberFormat.format(s.satisfaction.reopened)) : ''} />
      </div>

      <div className="grid gap-6 xl:grid-cols-[1.35fr_1fr]">
        <div className="min-w-0 space-y-6">
          <Card className="p-0">
            <div className="flex items-center justify-between border-b border-line px-5 py-3">
              <span className="font-semibold">{tr('الأعلى أولوية الآن')}</span>
              <Link to="/app/review" className="text-sm font-medium text-brand-700 dark:text-brand-300">{tr('فتح القائمة')}</Link>
            </div>
            {top.data?.reports.length ? (
              <ul className="divide-y divide-line">
                {top.data.reports.map((r) => (
                  <li key={r.id}>
                    <Link to={`/app/review/${r.id}`} className="flex flex-wrap items-center gap-3 px-5 py-3 hover:bg-surface-2">
                      <PriorityBadge level={r.priorityLevel} score={r.priorityScore} />
                      <CategoryChip category={r.category} />
                      <span className="min-w-0 flex-1 truncate text-sm text-ink-2">{r.summary ?? r.description}</span>
                      <span className="text-xs text-muted">{timeAgo(r.createdAt)}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            ) : <p className="px-5 py-8 text-center text-sm text-muted">{tr('لا شيء بانتظار المراجعة. أحسنتم!')}</p>}
          </Card>
          {s?.trend && (
            <Card>
              <LineChart title={tr('آخر 8 أسابيع: الوارد مقابل ما حُلّ')} bucket="week" data={s.trend}
                series={[{ key: 'received', label: tr('وصلت'), color: 'var(--chart-1)' }, { key: 'resolved', label: tr('حُلّت'), color: '#10b981' }]} height={220} />
            </Card>
          )}
        </div>

        <div className="min-w-0 space-y-6">
          {s && Object.values(c).some(Boolean) && (
            <Card>
              <DonutChart title={tr('بلاغات مناطقك حسب الحالة')} centerLabel={tr('بلاغ')}
                slices={(['NEW', 'UNDER_REVIEW', 'VERIFIED', 'IN_PROGRESS', 'CLOSED', 'REJECTED', 'DUPLICATE'] as ReportStatus[]).filter((st) => c[st]).map((st) => ({ key: st, label: t(`status.${st}`), value: c[st] ?? 0, color: STATUS_HEX[st] }))} />
            </Card>
          )}
          {s?.openByArea?.length ? (
            <Card>
              <BarList title={tr('البلاغات غير المحلولة حسب المنطقة')}
                rows={s.openByArea.map((a) => ({ key: String(a.areaId), label: a.name ?? tr('خارج المناطق المعرّفة'), value: a.count }))} />
            </Card>
          ) : null}
          {s && !overseeing && (
            <Card>
              <h3 className="mb-3 flex items-center gap-2 font-semibold"><Activity className="size-4 text-brand-600" />{tr('نشاطي')}</h3>
              <dl className="grid grid-cols-3 gap-2 text-center">
                <MyNumber label={tr('اليوم')} value={s.myActionsToday} />
                <MyNumber label={tr('هذا الأسبوع')} value={s.myActionsWeek} />
                <MyNumber label={tr('بلاغات أغلقتُها')} value={s.myResolved} />
              </dl>
            </Card>
          )}
          {s?.recent?.length ? (
            <Card>
              <h3 className="mb-3 font-semibold">{tr('آخر ما حدث')}</h3>
              <ul className="space-y-3">
                {s.recent.map((h, i) => (
                  <li key={i}>
                    <Link to={`/app/review/${h.reportId}`} className="flex items-start gap-2.5 text-sm hover:opacity-80">
                      <CategoryIcon icon={h.category?.icon} color={h.category?.color ?? '#64748b'} size="sm" />
                      <span className="min-w-0 flex-1">
                        <span className="block"><b>{h.by ?? tr('النظام')}</b>{' '}{tr('نقل')}{' '}<span dir="ltr">{h.reference}</span>{' '}{tr('إلى')}{' '}<StatusBadge status={h.toStatus} /></span>
                        <span className="text-xs text-muted">{h.category ? `${categoryName(h.category)} · ` : ''}{timeAgo(h.at)}</span>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </Card>
          ) : null}
        </div>
      </div>
    </section>
  );
}

function Attention({ to, Icon, tone, text }: { to: string; Icon: LucideIcon; tone: 'red' | 'amber'; text: string }) {
  return (
    <Link to={to} className={cx('flex items-center gap-3 rounded-2xl border p-3.5 text-sm font-medium transition hover:-translate-y-0.5',
      tone === 'red' ? 'border-red-200 bg-red-50 text-red-900 dark:border-red-900/60 dark:bg-red-950/30 dark:text-red-100' : 'border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-100')}>
      <Icon className="size-5 shrink-0" aria-hidden />
      <span className="flex-1">{text}</span>
      <ChevronLeft className="flip-ltr size-4 shrink-0" aria-hidden />
    </Link>
  );
}

function Kpi({ Icon, label, value, hint }: { Icon: LucideIcon; label: string; value: string; hint: string }) {
  return (
    <div className="rounded-card border border-line bg-surface p-4 shadow-card">
      <p className="flex items-center gap-1.5 text-sm text-muted"><Icon className="size-4" aria-hidden />{label}</p>
      <p className="mt-1.5 text-2xl font-bold tabular-nums">{value}</p>
      <p className="mt-0.5 text-xs text-muted">{hint}</p>
    </div>
  );
}

function MyNumber({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-xl bg-surface-2 p-3">
      <dd className="text-2xl font-bold tabular-nums">{numberFormat.format(value)}</dd>
      <dt className="text-xs text-muted">{label}</dt>
    </div>
  );
}
