import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { AnalyticsView, ExportButtons, PrintHeading, RangePicker, useRange, type Analytics } from '../../components/analytics';
import { Alert, cx, Spinner } from '../../components/ui';
import { get } from '../../lib/api';
import { errorText, tr } from '../../i18n';
import { OrgTabs, useOrgId, type OrgSummary } from './OrgTabs';

/** SPEC page 32: the organization's reports — workload, speed, areas, reviewers, AI accuracy; CSV and PDF. */
export function OrgReportsPage() {
  const orgId = useOrgId();
  const range = useRange();
  const q = useQuery({ queryKey: ['org', orgId, 'analytics', range.query], queryFn: () => get<Analytics>(`/org/${orgId}/analytics?${range.query}`), placeholderData: keepPreviousData });
  const org = useQuery({ queryKey: ['org', orgId, 'dashboard'], queryFn: () => get<OrgSummary>(`/org/${orgId}`) });
  return (
    <>
      <div className="no-print"><OrgTabs /></div>
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <RangePicker range={range} />
        <ExportButtons reportHref={`/print/org/${orgId}?${range.query}`} xlsxHref={`/api/v1/org/${orgId}/export.xlsx?${range.query}`} csvHref={`/api/v1/org/${orgId}/export.csv?${range.query}`} />
      </div>
      {q.isLoading && <Spinner />}
      {q.isError && <Alert tone="error">{errorText(q.error)}</Alert>}
      {q.data && (
        <div className={cx(q.isFetching && 'opacity-70')}>
          <PrintHeading title={tr('تقرير {0}', org.data?.organization.name ?? tr('المنظمة'))} data={q.data} />
          <AnalyticsView data={q.data} staff />
        </div>
      )}
    </>
  );
}
