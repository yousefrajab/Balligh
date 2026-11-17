import { PRIORITY_LEVELS, REPORT_STATUSES } from '@balligh/shared';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { AlertTriangle, ClipboardCheck, ImageOff, MapPin, Search, SlidersHorizontal, Users, X } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router';
import { CategoryChip, PriorityBadge, SeverityBadge, StatusBadge } from '../../components/report';
import { Alert, Button, cx, PageHeader } from '../../components/ui';
import { ListSkeleton } from '../../components/brand';
import { get } from '../../lib/api';
import { timeAgo, type Category } from '../../lib/reports';
import type { QueuePage, ReviewArea } from '../../lib/review';
import { errorText, numberFormat, t, tr, categoryName } from '../../i18n';
import { EmptyArt } from '../../components/illustrations';

const FILTER_KEYS = ['category', 'areaId', 'priority', 'aiFailed', 'from', 'to'] as const;

/**
 * SPEC page 25: the review queue. Defaults to open reports (new + under review) sorted by priority,
 * so the most urgent problem in the reviewer's areas is always on top. All filters live in the URL.
 */
export function ReviewQueuePage() {
  const [params, setParams] = useSearchParams();
  // The same queue serves the system admin's "all reports" (every organization, and reports outside every area).
  const allReports = useLocation().pathname.startsWith('/app/admin');
  const view = params.get('status') ?? 'open';
  const page = Number(params.get('page') ?? 1);
  const sort = params.get('sort') ?? 'priority';
  const [search, setSearch] = useState(params.get('q') ?? '');
  const [showFilters, setShowFilters] = useState(FILTER_KEYS.some((k) => params.get(k)));

  useEffect(() => {
    const id = setTimeout(() => update({ q: search || null, page: null }), 350);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search]);

  function update(changes: Record<string, string | null>) {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(changes)) { if (v) next.set(k, v); else next.delete(k); }
    setParams(next, { replace: true });
  }

  const qs = new URLSearchParams({ page: String(page), sort });
  if (view === 'open') qs.set('open', 'true');
  else if (view !== 'all') qs.set('status', view);
  if (params.get('q')) qs.set('search', params.get('q')!);
  for (const k of FILTER_KEYS) if (params.get(k)) qs.set(k, params.get(k)!);
  // Whole days: "to" includes the chosen day.
  if (params.get('from')) qs.set('from', `${params.get('from')}T00:00:00`);
  if (params.get('to')) qs.set('to', `${params.get('to')}T23:59:59`);

  const q = useQuery({ queryKey: ['review', 'queue', qs.toString()], queryFn: () => get<QueuePage>(`/review/reports?${qs}`), placeholderData: keepPreviousData });
  const categories = useQuery({ queryKey: ['public', 'categories'], queryFn: () => get<{ categories: Category[] }>('/public/categories') });
  const areas = useQuery({ queryKey: ['review', 'areas'], queryFn: () => get<{ areas: ReviewArea[] }>('/review/areas') });

  const counts = q.data?.countsByStatus ?? {};
  const all = Object.values(counts).reduce((a, b) => a + (b ?? 0), 0);
  const openCount = (counts.NEW ?? 0) + (counts.UNDER_REVIEW ?? 0);
  const pages = q.data ? Math.max(1, Math.ceil(q.data.total / q.data.pageSize)) : 1;
  const activeFilters = FILTER_KEYS.filter((k) => params.get(k)).length;

  return (
    <>
      <PageHeader title={allReports ? tr('كل البلاغات') : tr('قائمة المراجعة')}
        subtitle={allReports ? tr('بلاغات المنصة كلها: كل الجهات، ومن خارج المناطق المعرّفة، الأعلى أولوية أولاً.') : tr('بلاغات مناطق منظمتك، الأعلى أولوية أولاً.')} />

      <div className="mb-4 flex flex-wrap gap-2" role="tablist">
        <Tab active={view === 'open'} onClick={() => update({ status: null, page: null })} label={tr('بانتظار المراجعة')} count={openCount} />
        {REPORT_STATUSES.map((s) => (
          <Tab key={s} active={view === s} onClick={() => update({ status: s, page: null })} label={t(`status.${s}`)} count={counts[s] ?? 0} />
        ))}
        <Tab active={view === 'all'} onClick={() => update({ status: 'all', page: null })} label={tr('الكل')} count={all} />
      </div>

      <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center">
        <label className="relative block flex-1">
          <Search className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted" />
          <span className="sr-only">{tr('بحث')}</span>
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder={tr('ابحث برقم البلاغ أو الوصف')}
            className="h-10 w-full rounded-xl border border-line bg-surface ps-9 pe-3 text-sm focus:border-brand-500 focus:outline-none" />
        </label>
        <div className="flex gap-2">
          <Select label={tr('الترتيب')} value={sort} onChange={(v) => update({ sort: v === 'priority' ? null : v, page: null })}>
            <option value="priority">{tr('الأولوية')}</option>
            <option value="newest">{tr('الأحدث')}</option>
            <option value="oldest">{tr('الأقدم')}</option>
          </Select>
          <Button variant="secondary" size="sm" className="h-10" onClick={() => setShowFilters((s) => !s)} aria-expanded={showFilters}>
            <SlidersHorizontal className="size-4" />{' '}{tr('تصفية')}
            {activeFilters > 0 && <span className="rounded-full bg-brand-600 px-1.5 text-xs text-white">{numberFormat.format(activeFilters)}</span>}
          </Button>
        </div>
      </div>

      {showFilters && (
        <div className="mb-5 grid gap-3 rounded-card border border-line bg-surface p-4 sm:grid-cols-2 lg:grid-cols-4">
          <Select label={tr('الفئة')} value={params.get('category') ?? ''} onChange={(v) => update({ category: v || null, page: null })} block>
            <option value="">{tr('كل الفئات')}</option>
            {categories.data?.categories.map((c) => <option key={c.code} value={c.code}>{categoryName(c)}</option>)}
          </Select>
          <Select label={tr('المنطقة')} value={params.get('areaId') ?? ''} onChange={(v) => update({ areaId: v || null, page: null })} block>
            <option value="">{tr('كل المناطق')}</option>
            {areas.data?.areas.map((a) => <option key={a.id} value={a.id}>{a.name} ({t(`areaTypes.${a.type}`)})</option>)}
          </Select>
          <Select label={tr('الأولوية')} value={params.get('priority') ?? ''} onChange={(v) => update({ priority: v || null, page: null })} block>
            <option value="">{tr('كل المستويات')}</option>
            {[...PRIORITY_LEVELS].reverse().map((p) => <option key={p} value={p}>{t(`priority.${p}`)}</option>)}
          </Select>
          <div className="grid grid-cols-2 gap-2">
            <DateInput label={tr('من')} value={params.get('from') ?? ''} onChange={(v) => update({ from: v || null, page: null })} />
            <DateInput label={tr('إلى')} value={params.get('to') ?? ''} onChange={(v) => update({ to: v || null, page: null })} />
          </div>
          <label className="flex items-center gap-2 text-sm text-ink-2 sm:col-span-2">
            <input type="checkbox" className="size-4 accent-brand-600" checked={params.get('aiFailed') === 'true'}
              onChange={(e) => update({ aiFailed: e.target.checked ? 'true' : null, page: null })} />
            {tr('فقط البلاغات التي فشل تحليلها الآلي')}
          </label>
          {activeFilters > 0 && (
            <button className="inline-flex items-center gap-1 justify-self-start text-sm font-medium text-brand-700 sm:col-span-2 lg:justify-self-end dark:text-brand-300"
              onClick={() => update(Object.fromEntries([...FILTER_KEYS.map((k) => [k, null]), ['page', null]]))}>
              <X className="size-4" />{' '}{tr('مسح التصفية')}
            </button>
          )}
        </div>
      )}

      {q.isLoading && <ListSkeleton />}
      {q.isError && <Alert tone="error">{errorText(q.error)}</Alert>}
      {q.data && q.data.reports.length === 0 && (
        <div className="flex flex-col items-center rounded-card border border-dashed border-line bg-surface px-6 py-16 text-center">
          <EmptyArt Icon={ClipboardCheck} />
          <p className="mt-4 text-lg font-semibold">{view === 'open' && !activeFilters && !params.get('q') ? tr('لا شيء بانتظارك. أحسنت!') : tr('لا توجد بلاغات مطابقة')}</p>
        </div>
      )}

      {q.data && q.data.reports.length > 0 && (
        <ul className={cx('divide-y divide-line overflow-hidden rounded-card border border-line bg-surface shadow-card', q.isFetching && !q.isLoading && 'opacity-60')}>
          {q.data.reports.map((r) => (
            <li key={r.id}>
              <Link to={`/app/review/${r.id}`} className="group relative flex gap-4 p-4 transition hover:bg-surface-2">
                <span className={cx('absolute inset-y-3 start-0 w-1 rounded-e-full', r.priorityLevel === 'URGENT' || r.priorityLevel === 'HIGH' ? 'bg-signal-500' : r.priorityLevel === 'MEDIUM' ? 'bg-amber-400' : 'bg-transparent')} aria-hidden />
                <div className="relative size-20 shrink-0 overflow-hidden rounded-xl bg-surface-2 ring-1 ring-line sm:size-28">
                  {r.images[0] ? <img src={r.images[0].thumbUrl} alt="" loading="lazy" className="size-full object-cover transition duration-500 group-hover:scale-105" /> : <ImageOff className="m-auto mt-7 size-6 text-muted sm:mt-10" />}
                  {r.images.length > 1 && <span className="absolute bottom-1 end-1 rounded-md bg-black/60 px-1.5 text-[11px] font-semibold text-white">+{numberFormat.format(r.images.length - 1)}</span>}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <StatusBadge status={r.status} />
                    <PriorityBadge level={r.priorityLevel} score={r.priorityScore} />
                    {r.severity && <SeverityBadge severity={r.severity} />}
                    {r.aiStatus === 'FAILED' && <span className="inline-flex items-center gap-1 text-xs font-semibold text-red-600"><AlertTriangle className="size-3.5" />{' '}{tr('فشل التحليل')}</span>}
                    <span className="ms-auto text-xs text-muted" dir="ltr">{r.reference}</span>
                  </div>
                  <div className="mt-1.5"><CategoryChip category={r.category} /></div>
                  <p className="mt-1 line-clamp-2 text-sm text-ink-2">{r.summary ?? r.description}</p>
                  <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
                    <span>{timeAgo(r.createdAt)}{r.authorName ? ` · ${r.authorName}` : ''}</span>
                    <span className="inline-flex items-center gap-1"><MapPin className="size-3.5" /> {r.area?.name ?? tr('خارج المناطق المعرّفة')}</span>
                    {r.confirmationsCount > 0 && <span className="inline-flex items-center gap-1"><Users className="size-3.5" /> {tr('{0} تأكيد', numberFormat.format(r.confirmationsCount))}</span>}
                  </div>
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}

      {pages > 1 && (
        <nav className="mt-8 flex items-center justify-center gap-3" aria-label={tr('الصفحات')}>
          <Button variant="secondary" size="sm" disabled={page <= 1} onClick={() => update({ page: String(page - 1) })}>{tr('السابق')}</Button>
          <span className="text-sm text-ink-2">{tr('صفحة {0} من {1}', numberFormat.format(page), numberFormat.format(pages))} · {tr('{0} بلاغ', numberFormat.format(q.data!.total))}</span>
          <Button variant="secondary" size="sm" disabled={page >= pages} onClick={() => update({ page: String(page + 1) })}>{tr('التالي')}</Button>
        </nav>
      )}
    </>
  );
}

function Tab({ active, onClick, label, count }: { active: boolean; onClick: () => void; label: string; count: number }) {
  return (
    <button type="button" role="tab" aria-selected={active} onClick={onClick}
      className={cx('inline-flex items-center gap-2 rounded-full px-4 py-1.5 text-sm font-medium transition',
        active ? 'bg-brand-600 text-white' : 'bg-surface text-ink-2 ring-1 ring-line hover:text-ink')}>
      {label}
      <span className={cx('rounded-full px-1.5 text-xs', active ? 'bg-white/20' : 'bg-surface-2')}>{numberFormat.format(count)}</span>
    </button>
  );
}

const controlClass = 'h-10 rounded-xl border border-line bg-surface px-3 text-sm focus:border-brand-500 focus:outline-none';

function Select({ label, value, onChange, children, block }: { label: string; value: string; onChange: (v: string) => void; children: ReactNode; block?: boolean }) {
  return (
    <label className={cx('block', block && 'w-full')}>
      <span className={cx(block ? 'mb-1 block text-xs font-medium text-muted' : 'sr-only')}>{label}</span>
      <select value={value} onChange={(e) => onChange(e.target.value)} className={cx(controlClass, block && 'w-full')}>{children}</select>
    </label>
  );
}

function DateInput({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs font-medium text-muted">{label}</span>
      <input type="date" value={value} onChange={(e) => onChange(e.target.value)} className={cx(controlClass, 'w-full px-2')} />
    </label>
  );
}
