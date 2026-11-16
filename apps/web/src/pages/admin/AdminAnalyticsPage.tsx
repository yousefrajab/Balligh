import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'react-router';
import { AnalyticsView, ExportButtons, PrintHeading, RangePicker, useRange, type Analytics } from '../../components/analytics';
import { Alert, cx, PageHeader, Spinner } from '../../components/ui';
import { get } from '../../lib/api';
import type { AdminOrganization } from '../../lib/admin';
import { errorText, tr } from '../../i18n';

/** SPEC page 40: platform-wide (or per-organization) statistics with CSV and PDF export. */
export function AdminAnalyticsPage() {
  const range = useRange();
  const [params, setParams] = useSearchParams();
  const orgId = params.get('orgId') ?? '';
  const query = `${range.query}${orgId ? `&orgId=${orgId}` : ''}`;
  const q = useQuery({ queryKey: ['admin', 'analytics', query], queryFn: () => get<Analytics>(`/admin/analytics?${query}`), placeholderData: keepPreviousData });
  const orgs = useQuery({ queryKey: ['admin', 'organizations'], queryFn: () => get<{ organizations: AdminOrganization[] }>('/admin/organizations') });
  const orgName = orgs.data?.organizations.find((o) => String(o.id) === orgId)?.name;
  const pickOrg = (value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set('orgId', value); else next.delete('orgId');
    setParams(next, { replace: true });
  };
  return (
    <>
      <div className="no-print"><PageHeader title={tr('التقارير والإحصاءات')} subtitle={tr('أداء المنصة كلها أو منظمة واحدة، مع التصدير.')} /></div>
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div className="no-print flex flex-wrap items-center gap-2">
          <select aria-label={tr('المنظمة')} value={orgId} onChange={(e) => pickOrg(e.target.value)} className="h-9 rounded-lg border border-line bg-surface px-2 text-sm">
            <option value="">{tr('كل المنظمات')}</option>
            {orgs.data?.organizations.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
          </select>
          <RangePicker range={range} />
        </div>
        <ExportButtons reportHref={`/print/admin?${query}`} xlsxHref={`/api/v1/admin/export.xlsx?${query}`} csvHref={`/api/v1/admin/export.csv?${query}`} />
      </div>
      {q.isLoading && <Spinner />}
      {q.isError && <Alert tone="error">{errorText(q.error)}</Alert>}
      {q.data && (
        <div className={cx(q.isFetching && 'opacity-70')}>
          <PrintHeading title={orgName ? tr('تقرير {0}', orgName) : tr('تقرير منصة بلّغ')} data={q.data} />
          <AnalyticsView data={q.data} staff showOrganization={!orgId} />
        </div>
      )}
    </>
  );
}
