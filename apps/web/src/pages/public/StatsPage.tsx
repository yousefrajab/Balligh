import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { AnalyticsView, ExportButtons, PrintHeading, RangePicker, useRange, type Analytics } from '../../components/analytics';
import { Alert, cx, Spinner } from '../../components/ui';
import { get } from '../../lib/api';
import { errorText, numberFormat, tr } from '../../i18n';

/** SPEC page 6: public statistics — published reports only, by type, area and time. */
export function StatsPage() {
  const range = useRange();
  const q = useQuery({
    queryKey: ['public', 'stats', range.query],
    queryFn: () => get<Analytics & { received: number }>(`/public/stats?${range.query}`),
    placeholderData: keepPreviousData,
  });
  return (
    <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6">
      <div className="no-print mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold">{tr('الإحصائيات')}</h1>
          <p className="mt-1.5 text-ink-2">{tr('ما تكشفه بلاغات السكان عن مشكلات الأحياء ومواقع النزوح.')}</p>
        </div>
        <ExportButtons reportHref={`/print/stats?${range.query}`} />
      </div>
      <div className="mb-6"><RangePicker range={range} /></div>
      {q.isLoading && <Spinner />}
      {q.isError && <Alert tone="error">{errorText(q.error)}</Alert>}
      {q.data && (
        <div className={cx(q.isFetching && 'opacity-70')}>
          <PrintHeading title={tr('إحصائيات بلّغ العامة')} data={q.data} />
          <div className="mb-6">
            <Alert tone="info">
              {tr('وصل في هذه الفترة')}{' '}{numberFormat.format(q.data.received)}{' '}{tr('بلاغ. الأرقام أدناه لما وثّقه المراجعون فقط (')}{numberFormat.format(q.data.totals.received)}{tr(')؛ البلاغات غير المراجَعة أو المرفوضة لا تدخل فيها.')}
            </Alert>
          </div>
          <AnalyticsView data={q.data} />
        </div>
      )}
    </div>
  );
}
