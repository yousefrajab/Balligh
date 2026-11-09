import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowRight, Download, Play, Printer, RotateCcw } from 'lucide-react';
import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { Alert, Button, buttonClass, Card, cx, Spinner } from '../../components/ui';
import { get, post } from '../../lib/api';
import {
  METHOD_LABEL, STATUS_LABEL, type Experiment, type Progress, type Sample } from '../../lib/experiments';
import type { } from '../../lib/reports';
import { errorText, numberFormat, tr } from '../../i18n';
import { ResultsView } from './experiment/ResultsView';
import { SamplesView } from './experiment/SamplesView';

type Detail = { experiment: Experiment; progress: Progress; samples: Sample[] };

/** SPEC pages 42–43: the samples, the run, and the results of one experiment. */
export function ExperimentPage() {
  const id = Number(useParams().id);
  const qc = useQueryClient();
  const [tab, setTab] = useState<'samples' | 'results'>('samples');
  const q = useQuery({
    queryKey: ['experiments', id],
    queryFn: () => get<Detail>(`/admin/experiments/${id}`),
    refetchInterval: (query) => (query.state.data?.progress.running ? 3000 : false),
  });
  const run = useMutation({ meta: { success: tr('بدأ تشغيل التجربة.') }, mutationFn: () => post(`/admin/experiments/${id}/run`), onSuccess: () => qc.invalidateQueries({ queryKey: ['experiments'] }) });
  const retry = useMutation({ meta: { success: tr('أُعيد تشغيل العينات الفاشلة.') }, mutationFn: () => post(`/admin/experiments/${id}/retry-failed`), onSuccess: () => qc.invalidateQueries({ queryKey: ['experiments'] }) });

  if (q.isLoading) return <Spinner />;
  if (q.isError) return <Alert tone="error">{errorText(q.error)}</Alert>;
  const { experiment: e, progress: p, samples } = q.data!;
  const started = p.total > 0;
  const done = e.status === 'DONE';
  const resumable = started && !p.running && p.done < p.total;
  const showResults = tab === 'results' || (done && tab !== 'samples');

  return (
    <>
      <Link to="/app/admin/experiments" className="no-print mb-4 inline-flex items-center gap-1 text-sm font-medium text-ink-2 hover:text-ink"><ArrowRight className="flip-ltr size-4" />{' '}{tr('التجارب')}</Link>
      <div className="mb-5 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold sm:text-3xl">{e.name}</h1>
          <p className="mt-1 text-sm text-ink-2">
            {e.methods.map((m) => METHOD_LABEL[m]).join(tr(' مقابل '))} · <span dir="ltr">{e.model}</span>{' '}{tr('· حرارة')}{' '}{numberFormat.format(e.temperature)} ·
            {' '}{e.thinking === 'low' ? tr('تفكير منخفض') : tr('تفكير افتراضي')} · {numberFormat.format(e.repeats)}{' '}{tr('تكرار ·')}{' '}{STATUS_LABEL[e.status]}
          </p>
          {e.description && <p className="mt-1 max-w-3xl text-sm text-muted">{e.description}</p>}
        </div>
        <div className="no-print flex flex-wrap gap-2">
          {!started && <Button onClick={() => run.mutate()} loading={run.isPending} disabled={!samples.length}><Play className="size-4" />{' '}{tr('شغّل التجربة')}</Button>}
          {resumable && <Button onClick={() => run.mutate()} loading={run.isPending}><RotateCcw className="size-4" />{' '}{tr('استئناف')}</Button>}
          {!p.running && p.failed > 0 && !resumable && (
            <Button variant="secondary" onClick={() => retry.mutate()} loading={retry.isPending}><RotateCcw className="size-4" />{' '}{tr('أعد الفاشلة (')}{numberFormat.format(p.failed)})</Button>
          )}
          {started && <a href={`/api/v1/admin/experiments/${id}/results.csv`} className={buttonClass('secondary', 'md')} download><Download className="size-4" /> CSV</a>}
          {done && <button type="button" onClick={() => { setTab('results'); setTimeout(() => window.print(), 300); }} className={buttonClass('secondary', 'md')}><Printer className="size-4" /> PDF</button>}
        </div>
      </div>

      {(run.isError || retry.isError) && <div className="mb-4"><Alert tone="error">{errorText(run.error ?? retry.error)}</Alert></div>}
      {p.running && <p className="no-print mb-3 text-xs text-muted">{tr('تُرسل الطلبات بمعدل محدود حسب حصة Gemini (من الإعدادات)، ويُعاد الطلب تلقائياً عند تجاوز الحصة بدل احتسابه خطأ.')}</p>}
      {e.error && !p.running && <div className="mb-4"><Alert tone="error">{e.error}</Alert></div>}
      {started && (
        <Card className="no-print mb-5 p-4">
          <div className="flex items-center justify-between text-sm">
            <span className="font-medium">{p.running ? tr('جارٍ التشغيل…') : done ? tr('اكتمل التشغيل') : tr('متوقف')}</span>
            <span className="tabular-nums text-ink-2">{numberFormat.format(p.done)} / {numberFormat.format(p.total)}{' '}{tr('تصنيف')}{p.failed ? tr(' · {0} فشل', numberFormat.format(p.failed)) : ''}</span>
          </div>
          <div className="mt-2 h-2 overflow-hidden rounded-full bg-surface-2">
            <span className={cx('block h-full rounded-full', p.running ? 'bg-amber-500' : 'bg-brand-500')} style={{ width: `${p.total ? (p.done / p.total) * 100 : 0}%` }} />
          </div>
        </Card>
      )}

      <div className="no-print mb-5 flex gap-1 border-b border-line" role="tablist">
        {([['samples', tr('العينات ({0})', numberFormat.format(samples.length))], ['results', tr('النتائج')]] as const).map(([k, label]) => (
          <button key={k} role="tab" aria-selected={(k === 'results') === showResults} onClick={() => setTab(k)} disabled={k === 'results' && !started}
            className={cx('border-b-2 px-4 py-2.5 text-sm font-medium disabled:opacity-40', (k === 'results') === showResults ? 'border-brand-600 text-brand-700 dark:text-brand-300' : 'border-transparent text-ink-2')}>
            {label}
          </button>
        ))}
      </div>

      {showResults ? <ResultsView id={id} live={p.running} /> : <SamplesView id={id} samples={samples} locked={started} />}
    </>
  );
}

// ───────── Samples (page 42) ─────────

