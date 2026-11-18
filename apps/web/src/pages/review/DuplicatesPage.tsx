import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useSession } from '../../auth/session';
import { ArrowLeftRight, Copy, ExternalLink, GitMerge, ImageOff, Split } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Marker, Tooltip } from 'react-leaflet';
import { Link, useSearchParams } from 'react-router';
import { BaseMap, pinIcon } from '../../components/map';
import { CategoryChip, StatusBadge } from '../../components/report';
import { Alert, Button, Card, cx, PageHeader } from '../../components/ui';
import { ListSkeleton } from '../../components/brand';
import { get, post } from '../../lib/api';
import { timeAgo } from '../../lib/reports';
import type { DuplicatePair, QueueReport } from '../../lib/review';
import { dateTimeFormat, errorText, numberFormat, tr } from '../../i18n';
import { EmptyArt } from '../../components/illustrations';

type Page = { candidates: DuplicatePair[]; total: number; pending: number; page: number; pageSize: number };
type Decision = DuplicatePair['decision'];

const TABS: { value: Decision; label: string }[] = [
  { value: 'PENDING', label: tr('بانتظار القرار') },
  { value: 'CONFIRMED', label: tr('دُمجت') },
  { value: 'REJECTED', label: tr('ليست مكررة') },
];

/**
 * SPEC page 27: possible duplicates found automatically (distance, time, category, text, image).
 * The reviewer compares the two reports side by side and decides; nothing is merged without them.
 */
export function DuplicatesPage() {
  const [params, setParams] = useSearchParams();
  const decision = (params.get('decision') as Decision | null) ?? 'PENDING';
  const page = Number(params.get('page') ?? 1);
  const qs = new URLSearchParams({ decision, page: String(page) });
  const q = useQuery({ queryKey: ['review', 'duplicates', qs.toString()], queryFn: () => get<Page>(`/review/duplicates?${qs}`), placeholderData: keepPreviousData });
  const pages = q.data ? Math.max(1, Math.ceil(q.data.total / q.data.pageSize)) : 1;

  return (
    <>
      <PageHeader title={tr('البلاغات المحتمل تكرارها')} subtitle={tr('أزواج متشابهة اكتشفها النظام. قارن واحسم: الدمج يضيف البلاغ المكرر كتأكيد للأصلي.')} />
      <div className="mb-5 flex flex-wrap gap-2" role="tablist">
        {TABS.map((tab) => (
          <button key={tab.value} role="tab" aria-selected={decision === tab.value} onClick={() => setParams(tab.value === 'PENDING' ? {} : { decision: tab.value }, { replace: true })}
            className={cx('inline-flex items-center gap-2 rounded-full px-4 py-1.5 text-sm font-medium', decision === tab.value ? 'bg-brand-600 text-white' : 'bg-surface text-ink-2 ring-1 ring-line')}>
            {tab.label}
            {tab.value === 'PENDING' && q.data && <span className={cx('rounded-full px-1.5 text-xs', decision === 'PENDING' ? 'bg-white/20' : 'bg-surface-2')}>{numberFormat.format(q.data.pending)}</span>}
          </button>
        ))}
      </div>

      {q.isLoading && <ListSkeleton />}
      {q.isError && <Alert tone="error">{errorText(q.error)}</Alert>}
      {q.data?.candidates.length === 0 && (
        <div className="flex flex-col items-center rounded-card border border-dashed border-line bg-surface px-6 py-16 text-center">
          <EmptyArt Icon={Copy} tone="slate" />
          <p className="mt-4 text-lg font-semibold">{decision === 'PENDING' ? tr('لا توجد بلاغات مشتبه بتكرارها الآن') : tr('لا شيء هنا بعد')}</p>
        </div>
      )}
      <div className={cx('space-y-6', q.isFetching && !q.isLoading && 'opacity-60')}>
        {q.data?.candidates.map((c) => <PairCard key={c.id} pair={c} />)}
      </div>

      {pages > 1 && (
        <nav className="mt-8 flex items-center justify-center gap-3" aria-label={tr('الصفحات')}>
          <Button variant="secondary" size="sm" disabled={page <= 1} onClick={() => setParams({ decision, page: String(page - 1) })}>{tr('السابق')}</Button>
          <span className="text-sm text-ink-2">{tr('صفحة {0} من {1}', numberFormat.format(page), numberFormat.format(pages))}</span>
          <Button variant="secondary" size="sm" disabled={page >= pages} onClick={() => setParams({ decision, page: String(page + 1) })}>{tr('التالي')}</Button>
        </nav>
      )}
    </>
  );
}

function PairCard({ pair }: { pair: DuplicatePair }) {
  const qc = useQueryClient();
  // An overseeing system admin (no organization) sees the pairs; the team decides them.
  const canAct = (useSession().user?.memberships.length ?? 0) > 0;
  // By default the older report (match) stays; the reviewer can swap.
  const [originalId, setOriginalId] = useState(pair.matchId);
  const original = originalId === pair.matchId ? pair.match : pair.report;
  const copy = originalId === pair.matchId ? pair.report : pair.match;
  const decide = useMutation({
    meta: { success: tr('حُفظ القرار.') },
    mutationFn: (decision: 'CONFIRMED' | 'REJECTED') => post(`/review/duplicates/${pair.id}/decide`, { decision, originalId }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['review'] }),
  });
  const pending = pair.decision === 'PENDING';

  return (
    <Card className="p-0">
      <div className="flex flex-wrap items-center gap-x-6 gap-y-3 border-b border-line p-4">
        <ScoreRing value={pair.totalScore} />
        <div className="grid flex-1 grid-cols-2 gap-x-6 gap-y-1.5 text-sm sm:grid-cols-5">
          <Signal label={tr('المسافة')} value={tr('{0} م', numberFormat.format(Math.round(pair.distanceMeters)))} />
          <Signal label={tr('الفارق الزمني')} value={pair.hoursApart < 1 ? tr('أقل من ساعة') : pair.hoursApart < 48 ? tr('{0} ساعة', numberFormat.format(Math.round(pair.hoursApart))) : tr('{0} يوم', numberFormat.format(Math.round(pair.hoursApart / 24)))} />
          <Signal label={tr('الفئة')} value={pair.categoryScore === 1 ? tr('متطابقة') : tr('مختلفة')} good={pair.categoryScore === 1} />
          <Signal label={tr('تشابه النص')} value={pair.textScore === null ? '—' : `${numberFormat.format(Math.round(pair.textScore * 100))}%`} />
          <Signal label={tr('تشابه الصورة')} value={pair.imageScore === null ? '—' : `${numberFormat.format(Math.round(pair.imageScore * 100))}%`} />
        </div>
      </div>

      <div className="grid gap-4 p-4 lg:grid-cols-[1fr_1fr_0.9fr]">
        <Side report={original} label={tr('الأصلي (يبقى)')} tone="brand" />
        <Side report={copy} label={pending ? tr('المكرر (يُدمج فيه)') : tr('المكرر')} tone="violet" />
        <PairMap a={original} b={copy} />
      </div>

      {pending && !canAct ? (
        <p className="border-t border-line p-4 text-sm text-muted">{tr('وضع الإشراف: يحسم فريق الجهة المسؤولة هذا الزوج.')}</p>
      ) : pending ? (
        <div className="flex flex-wrap items-center gap-2 border-t border-line p-4">
          <Button size="sm" loading={decide.isPending && decide.variables === 'CONFIRMED'} onClick={() => decide.mutate('CONFIRMED')}>
            <GitMerge className="size-4" />{' '}{tr('دمج كمكرر')}
          </Button>
          <Button size="sm" variant="secondary" onClick={() => setOriginalId(originalId === pair.matchId ? pair.reportId : pair.matchId)}>
            <ArrowLeftRight className="size-4" />{' '}{tr('تبديل الأصلي')}
          </Button>
          <Button size="sm" variant="ghost" loading={decide.isPending && decide.variables === 'REJECTED'} onClick={() => decide.mutate('REJECTED')}>
            <Split className="size-4" />{' '}{tr('ليسا مكررين')}
          </Button>
          {decide.isError && <span className="text-sm text-red-600">{errorText(decide.error)}</span>}
        </div>
      ) : (
        <p className="border-t border-line p-4 text-sm text-muted">
          {pair.decision === 'CONFIRMED' ? tr('دُمج') : tr('حُسم كغير مكرر')}{pair.decidedAt ? ` · ${dateTimeFormat.format(new Date(pair.decidedAt))}` : ''}
        </p>
      )}
    </Card>
  );
}

function ScoreRing({ value }: { value: number }) {
  const pct = Math.round(value * 100);
  return (
    <div className="flex items-center gap-3">
      <div className="relative size-14 rounded-full" style={{ background: `conic-gradient(var(--color-brand-600) ${pct * 3.6}deg, var(--color-surface-2) 0)` }}>
        <span className="absolute inset-1.5 flex items-center justify-center rounded-full bg-surface text-sm font-bold tabular-nums">{numberFormat.format(pct)}%</span>
      </div>
      <span className="text-sm text-ink-2">{tr('درجة')}<br />{tr('التشابه')}</span>
    </div>
  );
}

function Signal({ label, value, good }: { label: string; value: string; good?: boolean }) {
  return (
    <div>
      <span className="block text-xs text-muted">{label}</span>
      <span className={cx('font-semibold', good && 'text-emerald-700 dark:text-emerald-300')}>{value}</span>
    </div>
  );
}

function Side({ report, label, tone }: { report: QueueReport; label: string; tone: 'brand' | 'violet' }) {
  const img = report.images[0];
  return (
    <div className="flex flex-col overflow-hidden rounded-xl border border-line">
      <span className={cx('px-3 py-1.5 text-xs font-semibold', tone === 'brand' ? 'bg-brand-50 text-brand-800 dark:bg-brand-900/40 dark:text-brand-200' : 'bg-violet-50 text-violet-800 dark:bg-violet-950/40 dark:text-violet-200')}>{label}</span>
      <div className="aspect-[4/3] bg-surface-2">
        {img ? <img src={img.url} alt="" loading="lazy" className="size-full object-cover" /> : <ImageOff className="m-auto mt-16 size-8 text-muted" />}
      </div>
      <div className="flex flex-1 flex-col gap-1.5 p-3">
        <div className="flex items-center justify-between gap-2">
          <StatusBadge status={report.status} />
          <span className="text-xs text-muted" dir="ltr">{report.reference}</span>
        </div>
        <CategoryChip category={report.category} />
        <p className="text-sm leading-6 text-ink-2">{report.description}</p>
        <p className="mt-auto pt-1 text-xs text-muted">{timeAgo(report.createdAt)}{report.authorName ? ` · ${report.authorName}` : ''}</p>
        <Link to={`/app/review/${report.id}`} className="inline-flex items-center gap-1 text-sm font-medium text-brand-700 dark:text-brand-300">
          {tr('فتح البلاغ')}{' '}<ExternalLink className="size-3.5" />
        </Link>
      </div>
    </div>
  );
}

function PairMap({ a, b }: { a: QueueReport; b: QueueReport }) {
  const iconA = useMemo(() => pinIcon('#225f44', 26), []);
  const iconB = useMemo(() => pinIcon('#7c3aed', 22), []);
  const center: [number, number] = [(a.latitude + b.latitude) / 2, (a.longitude + b.longitude) / 2];
  return (
    <BaseMap center={center} zoom={18} className="h-64 lg:h-auto lg:min-h-64">
      <Marker position={[a.latitude, a.longitude]} icon={iconA}><Tooltip>{a.reference}{' '}{tr('(الأصلي)')}</Tooltip></Marker>
      <Marker position={[b.latitude, b.longitude]} icon={iconB}><Tooltip>{b.reference}</Tooltip></Marker>
    </BaseMap>
  );
}
