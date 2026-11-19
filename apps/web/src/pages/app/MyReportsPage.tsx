import { type ReportStatus, REPORT_STAGE_KEYS, REPORT_STAGES, type ReportStage } from '@balligh/shared';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { FileSearch, PlusCircle, Search } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { ReportCard } from '../../components/report';
import { Alert, Button, buttonClass, cx, PageHeader } from '../../components/ui';
import { ListSkeleton } from '../../components/brand';
import { QueuedReports } from '../../components/outbox';
import { get } from '../../lib/api';
import type { Report } from '../../lib/reports';
import { errorText, numberFormat, tr } from '../../i18n';
import { EmptyArt } from '../../components/illustrations';

type Page = { reports: Report[]; total: number; page: number; pageSize: number; countsByStatus: Partial<Record<ReportStatus, number>> };

const STAGE_LABEL = (): Record<ReportStage, string> => ({
  waiting: tr('بانتظار المراجعة'), working: tr('قيد المعالجة'), resolved: tr('تم حلّها'), notAccepted: tr('مرفوضة أو مكررة'),
});

/** SPEC page 19: my reports with status tabs, search and pagination (state kept in the URL). */
export function MyReportsPage() {
  const [params, setParams] = useSearchParams();
  const status = (params.get('status') as ReportStatus | null) ?? undefined;
  // Tabs are the stages a reporter understands; an old ?status= link still works and lights its stage.
  const stage = (params.get('stage') as ReportStage | null) ?? (status ? REPORT_STAGE_KEYS.find((k) => (REPORT_STAGES[k] as readonly string[]).includes(status)) : undefined);
  const page = Number(params.get('page') ?? 1);
  const [search, setSearch] = useState(params.get('q') ?? '');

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

  const qs = new URLSearchParams({ page: String(page), ...(status ? { status } : stage ? { stage } : {}), ...(params.get('q') ? { search: params.get('q')! } : {}) });
  const q = useQuery({ queryKey: ['reports', 'mine', qs.toString()], queryFn: () => get<Page>(`/reports/mine?${qs}`), placeholderData: keepPreviousData });
  const counts = q.data?.countsByStatus ?? {};
  const all = Object.values(counts).reduce((a, b) => a + (b ?? 0), 0);
  const pages = q.data ? Math.max(1, Math.ceil(q.data.total / q.data.pageSize)) : 1;

  return (
    <>
      <PageHeader title={tr('بلاغاتي')} subtitle={tr('كل البلاغات التي أرسلتها وحالتها.')}
        actions={<Link to="/app/reports/new" className={buttonClass('primary')}><PlusCircle className="size-5" />{' '}{tr('بلاغ جديد')}</Link>} />
      {params.get('queued') && (
        <div className="mb-4"><Alert tone="info">{tr('لا يوجد اتصال بالإنترنت الآن، فحُفظ بلاغك على هذا الجهاز. سيُرسل تلقائياً فور عودة الاتصال، ولن يضيع إن أغلقت التطبيق.')}</Alert></div>
      )}
      <QueuedReports />

      <div className="mb-5 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap gap-2" role="tablist">
          <Tab active={!stage} onClick={() => update({ status: null, stage: null, page: null })} label={tr('الكل')} count={all} />
          {REPORT_STAGE_KEYS.map((k) => {
            const n = REPORT_STAGES[k].reduce((sum, st) => sum + (counts[st] ?? 0), 0);
            // "Not accepted" only when there is something in it: a reporter rarely needs it.
            if (k === 'notAccepted' && !n) return null;
            return <Tab key={k} active={stage === k} onClick={() => update({ status: null, stage: k, page: null })} label={STAGE_LABEL()[k]} count={n} />;
          })}
        </div>
        <label className="relative block lg:w-72">
          <Search className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted" />
          <span className="sr-only">{tr('بحث')}</span>
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder={tr('ابحث بالوصف أو رقم البلاغ')}
            className="h-10 w-full rounded-xl border border-line bg-surface ps-9 pe-3 text-sm focus:border-brand-500 focus:outline-none" />
        </label>
      </div>

      {q.isLoading && <ListSkeleton variant="cards" count={6} />}
      {q.isError && <Alert tone="error">{errorText(q.error)}</Alert>}
      {q.data && q.data.reports.length === 0 && (
        <div className="flex flex-col items-center rounded-card border border-dashed border-line bg-surface px-6 py-16 text-center">
          <EmptyArt Icon={FileSearch} />
          <p className="mt-4 text-lg font-semibold">{all === 0 ? tr('لم ترسل أي بلاغ بعد') : tr('لا توجد بلاغات مطابقة')}</p>
          {all === 0 && <Link to="/app/reports/new" className={cx(buttonClass('primary'), 'mt-5')}>{tr('أرسل بلاغك الأول')}</Link>}
        </div>
      )}

      <div className={cx('grid gap-5 sm:grid-cols-2 xl:grid-cols-3', q.isFetching && !q.isLoading && 'opacity-60')}>
        {q.data?.reports.map((r) => <ReportCard key={r.id} report={r} to={`/app/reports/${r.id}`} />)}
      </div>

      {pages > 1 && (
        <nav className="mt-8 flex items-center justify-center gap-3" aria-label={tr('الصفحات')}>
          <Button variant="secondary" size="sm" disabled={page <= 1} onClick={() => update({ page: String(page - 1) })}>{tr('السابق')}</Button>
          <span className="text-sm text-ink-2">{tr('صفحة {0} من {1}', numberFormat.format(page), numberFormat.format(pages))}</span>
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
