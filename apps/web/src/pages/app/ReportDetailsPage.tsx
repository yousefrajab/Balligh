import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, ArrowRight, CheckCircle2, Clock, Loader2, MapPin, RefreshCw, ScanSearch, Users, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Circle, Marker } from 'react-leaflet';
import { Link, useParams, useSearchParams } from 'react-router';
import { BaseMap, pinIcon } from '../../components/map';
import { ChatPanel } from '../../components/chat';
import { CategoryChip, PriorityBadge, ProgressSteps, SeverityBadge, StatusBadge, Timeline } from '../../components/report';
import { BeforeAfter, FeedbackCard, FeedbackList } from '../../components/resolution';
import { Alert, Button, Card, cx, Spinner } from '../../components/ui';
import { EnablePushPrompt } from '../../components/push';
import { DeleteReportButton } from '../../components/deleteReport';
import { get, patch, post } from '../../lib/api';
import type { Analysis, Category, HistoryEntry, Report } from '../../lib/reports';
import { dateTimeFormat, errorText, numberFormat, tr, categoryName } from '../../i18n';

type Details = { report: Report; isOwner: boolean; confirmedByMe: boolean; analysis: Analysis | null; history: HistoryEntry[] };

/** SPEC page 20: one report — photos, AI analysis, location, timeline. Polls while the analysis is running. */
export function ReportDetailsPage() {
  const { id } = useParams();
  const [params] = useSearchParams();
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ['reports', id],
    queryFn: () => get<Details>(`/reports/${id}`),
    refetchInterval: (query) => (query.state.data?.report.aiStatus === 'PENDING' ? 2500 : false),
  });

  if (q.isLoading) return <Spinner />;
  if (q.isError) return <Alert tone="error">{errorText(q.error)}</Alert>;
  const { report, analysis, history, isOwner } = q.data!;
  const refresh = () => qc.invalidateQueries({ queryKey: ['reports'] });

  return (
    <>
      <Link to="/app/reports" className="mb-4 inline-flex items-center gap-1 text-sm font-medium text-ink-2 hover:text-ink">
        <ArrowRight className="flip-ltr size-4" />{' '}{tr('بلاغاتي')}
      </Link>
      {params.get('created') && <div className="mb-4"><Alert tone="success">{tr('وصل بلاغك برقم')}{' '}<b dir="ltr">{report.reference}</b>{tr('. شكراً لك! يمكنك متابعة حالته من هنا.')}</Alert></div>}
      {params.get('created') && <EnablePushPrompt />}
      {params.get('confirmed') && <div className="mb-4"><Alert tone="success">{tr('شكراً، أضفنا تأكيدك إلى هذا البلاغ بدل إنشاء بلاغ مكرر.')}</Alert></div>}

      <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge status={report.status} />
            {report.severity && <SeverityBadge severity={report.severity} />}
            <PriorityBadge level={report.priorityLevel} score={report.priorityScore} />
          </div>
          <h1 className="mt-3 text-2xl font-bold sm:text-3xl">{categoryName(report.category) ?? tr('بلاغ')}</h1>
          <p className="mt-1 text-sm text-muted" dir="ltr">{report.reference}</p>
        </div>
        <div className="flex flex-wrap gap-4 text-sm text-ink-2">
          <span className="inline-flex items-center gap-1.5"><Clock className="size-4" /> {dateTimeFormat.format(new Date(report.createdAt))}</span>
          <span className="inline-flex items-center gap-1.5"><Users className="size-4" /> {tr('{0} تأكيد', numberFormat.format(report.confirmationsCount))}</span>
          {isOwner && <DeleteReportButton reportId={report.id} reference={report.reference} after="/app/reports" />}
        </div>
      </div>

      <Card className="mb-6 px-3 py-4 sm:px-6"><ProgressSteps status={report.status} /></Card>
      {report.status === 'CLOSED' && (
        <div className="mb-6 flex items-start gap-3 rounded-card border border-emerald-200 bg-emerald-50 p-4 text-emerald-900 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-100" role="status">
          <CheckCircle2 className="mt-0.5 size-6 shrink-0 text-emerald-600" aria-hidden />
          <div>
            <p className="font-bold">{tr('تم حل المشكلة وإغلاق البلاغ ✅')}</p>
            <p className="mt-0.5 text-sm">{report.closeReason ? `${tr('ما قامت به الجهة:')} ${report.closeReason}` : tr('أنهت الجهة المسؤولة معالجة المشكلة.')}{' '}{tr('شكراً لأنك بلّغت عنها.')}</p>
          </div>
        </div>
      )}
      <div className="grid gap-6 lg:grid-cols-[1.4fr_1fr]">
        <div className="space-y-6">
          {isOwner && report.canGiveFeedback && <FeedbackCard endpoint={`/reports/${report.id}/feedback`} onDone={refresh} />}
          <BeforeAfter before={report.images} after={report.afterImages} check={report.resolutionCheck} />
          <Gallery report={report} />
          <Card>
            <h2 className="mb-2 text-lg font-semibold">{tr('الوصف')}</h2>
            <p className="whitespace-pre-line leading-7 text-ink-2">{report.description}</p>
            <p className="mt-3 text-sm text-muted">{tr('لوحظت:')}{' '}{dateTimeFormat.format(new Date(report.observedAt))}</p>
          </Card>
          <Card>
            <h2 className="mb-3 flex items-center gap-2 text-lg font-semibold"><MapPin className="size-5 text-brand-600" />{' '}{tr('الموقع')}</h2>
            <LocationMap report={report} />
            <p className="mt-2 text-sm text-muted">
              {report.area ? `${report.area.name} · ` : ''}{tr('الموقع الدقيق يظهر لك وللمراجعين فقط.')}
            </p>
          </Card>
        </div>

        <div className="space-y-6">
          <AnalysisCard report={report} analysis={analysis} canEdit={isOwner && report.status === 'NEW'} onChanged={refresh} />
          {isOwner && <ChatPanel reportId={report.id} />}
          {report.feedback.length > 0 && (
            <Card>
              <h2 className="mb-3 text-lg font-semibold">{tr('ردّك بعد الإغلاق')}</h2>
              <FeedbackList feedback={report.feedback} />
            </Card>
          )}
          <Card>
            <h2 className="mb-4 text-lg font-semibold">{tr('سجل الحالة')}</h2>
            <Timeline history={history} />
          </Card>
        </div>
      </div>
    </>
  );
}

export function Gallery({ report }: { report: Report }) {
  const [active, setActive] = useState(0);
  const [zoom, setZoom] = useState(false);
  useEffect(() => {
    if (!zoom) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setZoom(false);
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [zoom]);
  const img = report.images[active];
  if (!img) return null;
  return (
    <Card className="p-3">
      <button type="button" onClick={() => setZoom(true)} aria-label={tr('تكبير الصورة')} className="block w-full cursor-zoom-in overflow-hidden rounded-xl bg-surface-2">
        <img src={img.url} alt={tr('صورة المشكلة')} className="max-h-[460px] w-full object-contain" />
      </button>
      {report.images.length > 1 && (
        <div className="mt-3 flex gap-2">
          {report.images.map((im, i) => (
            <button key={im.thumbUrl} type="button" onClick={() => setActive(i)} aria-label={tr('الصورة {0}', i + 1)} aria-pressed={i === active}
              className={cx('size-16 overflow-hidden rounded-lg ring-2', i === active ? 'ring-brand-500' : 'ring-transparent opacity-70')}>
              <img src={im.thumbUrl} alt="" className="size-full object-cover" />
            </button>
          ))}
        </div>
      )}
      {zoom && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4" role="dialog" aria-modal aria-label={tr('الصورة مكبّرة')}>
          <button type="button" tabIndex={-1} aria-hidden onClick={() => setZoom(false)} className="absolute inset-0 cursor-zoom-out bg-black/85" />
          <img src={img.url} alt={tr('صورة المشكلة مكبّرة')} className="relative max-h-full max-w-full object-contain" />
          <button type="button" autoFocus onClick={() => setZoom(false)} className="absolute top-4 end-4 flex size-10 items-center justify-center rounded-full bg-white/15 text-white" aria-label={tr('إغلاق')}><X /></button>
        </div>
      )}
    </Card>
  );
}

function LocationMap({ report }: { report: Report }) {
  const icon = useMemo(() => pinIcon(report.category?.color ?? '#225f44', 30), [report.category?.color]);
  const pos: [number, number] = [report.latitude, report.longitude];
  return (
    <BaseMap satellite center={pos} zoom={18} className="h-72">
      {report.accuracyMeters ? <Circle center={pos} radius={report.accuracyMeters} pathOptions={{ color: '#225f44', weight: 1, fillOpacity: 0.12 }} /> : null}
      <Marker position={pos} icon={icon} />
    </BaseMap>
  );
}

/** What Gemini suggested, how confident it was, and (for the author, while new) the option to correct it. */
function AnalysisCard({ report, analysis, canEdit, onChanged }: { report: Report; analysis: Analysis | null; canEdit: boolean; onChanged: () => void }) {
  const [editing, setEditing] = useState(false);
  const categories = useQuery({ queryKey: ['public', 'categories'], queryFn: () => get<{ categories: Category[] }>('/public/categories'), enabled: editing });
  const change = useMutation({ meta: { success: tr('صُحّح تصنيف البلاغ.') }, mutationFn: (code: string) => patch(`/reports/${report.id}/category`, { categoryCode: code }), onSuccess: () => { setEditing(false); onChanged(); } });
  const retry = useMutation({ meta: { success: tr('أُرسل البلاغ للتحليل من جديد.'), errorToast: true }, mutationFn: () => post(`/reports/${report.id}/reanalyze`), onSuccess: onChanged });

  return (
    <Card className="border-brand-200 dark:border-brand-800">
      <h2 className="mb-4 flex items-center gap-2 text-lg font-semibold"><ScanSearch className="size-5 text-brand-600" />{' '}{tr('التصنيف التلقائي')}</h2>

      {report.aiStatus === 'PENDING' && (
        <div className="flex items-center gap-3 rounded-xl bg-surface-2 p-4 text-ink-2">
          <Loader2 className="size-5 animate-spin text-brand-600" />{' '}{tr('يحلل Gemini الصور والوصف الآن…')}
        </div>
      )}

      {report.aiStatus === 'FAILED' && (
        <div className="space-y-3">
          <Alert tone="error">{tr('تعذّر التحليل الآلي هذه المرة. سيراجع البلاغ مختص يدوياً، ويمكنك إعادة المحاولة.')}</Alert>
          <Button size="sm" variant="secondary" onClick={() => retry.mutate()} loading={retry.isPending}><RefreshCw className="size-4" />{' '}{tr('إعادة التحليل')}</Button>
        </div>
      )}

      {report.aiStatus === 'DONE' && analysis && (
        <dl className="space-y-4">
          <div>
            <dt className="text-sm text-muted">{tr('التصنيف')}</dt>
            <dd className="mt-1 flex flex-wrap items-center justify-between gap-2">
              <CategoryChip category={report.category} />
              {canEdit && !editing && <button onClick={() => setEditing(true)} className="text-sm font-medium text-brand-700 dark:text-brand-300">{tr('تصحيح التصنيف')}</button>}
            </dd>
            {analysis.categoryCode === 'NOT_A_PROBLEM' && <p className="mt-2 text-sm text-amber-700">{tr('لم يتعرّف النموذج على مشكلة واضحة في الصورة. تأكد من التصنيف.')}</p>}
          </div>
          {editing && (
            <div className="rounded-xl border border-line p-3">
              <p className="mb-2 text-sm text-ink-2">{tr('اختر النوع الصحيح:')}</p>
              <div className="flex flex-wrap gap-2">
                {categories.data?.categories.map((c) => (
                  <button key={c.code} onClick={() => change.mutate(c.code)} disabled={change.isPending}
                    className={cx('inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm', c.code === report.category?.code ? 'border-brand-500 bg-brand-50 dark:bg-brand-900/40' : 'border-line hover:border-brand-300')}>
                    <span className="size-2 rounded-full" style={{ background: c.color }} /> {categoryName(c)}
                  </button>
                ))}
              </div>
              {change.isError && <p className="mt-2 text-sm text-red-600">{errorText(change.error)}</p>}
            </div>
          )}
          {analysis.confidence !== null && (
            <div>
              <dt className="flex justify-between text-sm text-muted"><span>{tr('ثقة النموذج')}</span><span>{numberFormat.format(Math.round(analysis.confidence * 100))}%</span></dt>
              <dd className="mt-1.5 h-2 overflow-hidden rounded-full bg-surface-2">
                <span className="block h-full rounded-full bg-brand-500" style={{ width: `${Math.round(analysis.confidence * 100)}%` }} />
              </dd>
            </div>
          )}
          {analysis.summary && (
            <div><dt className="text-sm text-muted">{tr('الملخص')}</dt><dd className="mt-1 leading-7">{analysis.summary}</dd></div>
          )}
          {analysis.hazards && analysis.hazards.length > 0 && (
            <div>
              <dt className="text-sm text-muted">{tr('مخاطر ظاهرة')}</dt>
              <dd className="mt-1.5 flex flex-wrap gap-2">
                {analysis.hazards.map((h) => <span key={h} className="inline-flex items-center gap-1 rounded-full bg-red-50 px-2.5 py-1 text-xs font-medium text-red-700 dark:bg-red-950/40 dark:text-red-300"><AlertTriangle className="size-3.5" /> {h}</span>)}
              </dd>
            </div>
          )}
          {analysis.imageTextConsistent === false && (
            <p className="text-sm text-amber-700 dark:text-amber-300">{tr('لاحظ النموذج اختلافاً بين الصورة والوصف.')}</p>
          )}
          {analysis.keywords && analysis.keywords.length > 0 && (
            <div>
              <dt className="text-sm text-muted">{tr('كلمات مفتاحية')}</dt>
              <dd className="mt-1.5 flex flex-wrap gap-1.5">{analysis.keywords.map((k) => <span key={k} className="rounded-md bg-surface-2 px-2 py-0.5 text-xs">{k}</span>)}</dd>
            </div>
          )}
          <p className="flex items-center gap-1.5 border-t border-line pt-3 text-xs text-muted">
            <CheckCircle2 className="size-3.5" />{' '}{tr('اقتراح آلي من')}{' '}{analysis.model.replace('mock:', tr('وضع تجريبي · '))}
            {analysis.latencyMs ? tr(' · {0} ث', numberFormat.format(Math.round(analysis.latencyMs / 100) / 10)) : ''}{' '}{tr('· يراجعه مختص قبل اعتماده.')}
          </p>
        </dl>
      )}
    </Card>
  );
}
