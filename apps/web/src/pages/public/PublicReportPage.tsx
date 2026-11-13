import { useQuery } from '@tanstack/react-query';
import { ArrowRight, ImageOff, Info, Users } from 'lucide-react';
import { useMemo } from 'react';
import { Circle, Marker } from 'react-leaflet';
import { Link, useParams } from 'react-router';
import { BaseMap, pinIcon } from '../../components/map';
import { CategoryChip, SeverityBadge, StatusBadge } from '../../components/report';
import { Alert, buttonClass, Spinner } from '../../components/ui';
import { get } from '../../lib/api';
import type { PublicReport } from '../../lib/reports';
import { dateFormat, errorText, numberFormat, tr, categoryName } from '../../i18n';
import { BeforeAfter, Stars } from '../../components/resolution';

/** SPEC page 5: anonymised public view of a published report. */
export function PublicReportPage() {
  const { reference } = useParams();
  const q = useQuery({ queryKey: ['public', 'report', reference], queryFn: () => get<{ report: PublicReport }>(`/public/reports/${reference}`) });
  const icon = useMemo(() => pinIcon(q.data?.report.category?.color ?? '#225f44', 28), [q.data?.report.category?.color]);

  return (
    <section className="mx-auto max-w-5xl px-4 py-10 sm:px-6">
      <Link to="/map" className="mb-5 inline-flex items-center gap-1 text-sm font-medium text-ink-2 hover:text-ink"><ArrowRight className="flip-ltr size-4" />{' '}{tr('الخريطة')}</Link>
      {q.isLoading && <Spinner />}
      {q.isError && <Alert tone="error">{errorText(q.error)}</Alert>}
      {q.data && (() => {
        const r = q.data.report;
        const pos: [number, number] = [r.latitude, r.longitude];
        return (
          <div className="grid gap-6 lg:grid-cols-[1.3fr_1fr]">
            <div className="space-y-5">
              <div>
                <div className="flex flex-wrap items-center gap-2"><StatusBadge status={r.status} />{r.severity && <SeverityBadge severity={r.severity} />}</div>
                <h1 className="mt-3 text-3xl font-bold">{categoryName(r.category) ?? tr('بلاغ')}</h1>
                <p className="mt-1 text-sm text-muted" dir="ltr">{r.reference}</p>
              </div>
              {r.images[0] ? (
                <img src={r.images[0].url} alt={tr('صورة المشكلة')} className="max-h-[420px] w-full rounded-card border border-line object-cover" />
              ) : (
                <div className="flex h-48 flex-col items-center justify-center gap-2 rounded-card border border-dashed border-line text-sm text-muted">
                  <ImageOff className="size-8" />{' '}{tr('الصورة غير منشورة لحماية خصوصية الأشخاص فيها')}
                </div>
              )}
              <p className="text-lg leading-8 text-ink-2">{r.summary}</p>
              <BeforeAfter before={r.images} after={r.afterImages} check={r.resolutionCheck} />
              {r.feedback[0]?.resolved && (
                <p className="flex flex-wrap items-center gap-2 rounded-xl bg-emerald-50 p-3 text-sm font-medium text-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-100">
                  {tr('أكّد صاحب البلاغ أن المشكلة حُلّت')} {r.feedback[0].rating ? <Stars value={r.feedback[0].rating} /> : null}
                </p>
              )}
              <dl className="grid grid-cols-2 gap-4 rounded-card border border-line bg-surface p-5 text-sm">
                <div><dt className="text-muted">{tr('الفئة')}</dt><dd className="mt-1"><CategoryChip category={r.category} /></dd></div>
                <div><dt className="text-muted">{tr('تاريخ الملاحظة')}</dt><dd className="mt-1 font-medium">{dateFormat.format(new Date(r.observedAt))}</dd></div>
                <div><dt className="text-muted">{tr('المنطقة')}</dt><dd className="mt-1 font-medium">{r.area?.name ?? '—'}</dd></div>
                <div><dt className="text-muted">{tr('التأكيدات')}</dt><dd className="mt-1 inline-flex items-center gap-1 font-medium"><Users className="size-4" /> {numberFormat.format(r.confirmationsCount)}</dd></div>
              </dl>
            </div>
            <div className="space-y-4">
              <BaseMap center={pos} zoom={16} className="h-72">
                <Circle center={pos} radius={100} pathOptions={{ color: '#225f44', fillOpacity: 0.12 }} />
                <Marker position={pos} icon={icon} />
              </BaseMap>
              <p className="flex gap-2 text-sm text-muted"><Info className="size-4 shrink-0" />{' '}{tr('الموقع تقريبي (نحو 100 متر) لحماية خصوصية السكان. هوية المُبلّغ لا تُنشر.')}</p>
              <div className="rounded-card bg-brand-50 p-5 dark:bg-brand-900/30">
                <p className="font-semibold">{tr('ترى مشكلة أخرى في منطقتك؟')}</p>
                <Link to="/report" className={`${buttonClass('primary', 'sm')} mt-3`}>{tr('بلّغ عنها')}</Link>
              </div>
            </div>
          </div>
        );
      })()}
    </section>
  );
}
