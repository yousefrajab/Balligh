/** SPEC page 43: metrics per method, per class, per sample condition. */
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Alert, Card, cx, Spinner } from '../../../components/ui';
import { get } from '../../../lib/api';
import {
  CONDITION_LABEL, pct, type Condition, type Method, type MethodResult,
  type Results } from '../../../lib/experiments';
import type { } from '../../../lib/reports';
import { errorText, numberFormat, tr } from '../../../i18n';
import { ComparisonCard } from './ComparisonCard';
import { Confusion } from './Confusion';

export function ResultsView({ id, live }: { id: number; live: boolean }) {
  const q = useQuery({ queryKey: ['experiments', id, 'results'], queryFn: () => get<Results>(`/admin/experiments/${id}/results`), refetchInterval: live ? 5000 : false });
  const [method, setMethod] = useState<Method | null>(null);
  if (q.isLoading) return <Spinner />;
  if (q.isError) return <Alert tone="error">{errorText(q.error)}</Alert>;
  const r = q.data!;
  const name = (code: string) => r.names[code] ?? code;
  // Default to image + text when it has results, else the first method that does.
  const withResults = r.byMethod.filter((m) => m.metrics);
  const selected = r.byMethod.find((m) => m.method === method)
    ?? withResults.find((m) => m.method === 'IMAGE_TEXT') ?? withResults[0] ?? r.byMethod[0];

  return (
    <div className="space-y-6">
      <div className="print-only mb-2 text-sm">{tr('منصة بلّغ · نتائج التجربة البحثية ·')}{' '}{numberFormat.format(r.samples.total)}{' '}{tr('عينة')}</div>

      <Card>
        <h2 className="mb-1 text-lg font-semibold">{tr('المقارنة العامة')}</h2>
        <p className="mb-4 text-sm text-muted">{tr('التكرار الأول لكل طريقة؛ «± » الانحراف المعياري عبر التكرارات.')}</p>
        <div className="relative overflow-x-auto">
          <table className="w-full min-w-[680px] text-sm">
            <thead className="bg-surface-2 text-xs text-muted">
              <tr>{[tr('الطريقة'), 'Accuracy', 'Macro F1', 'Weighted F1', 'Macro Precision', 'Macro Recall', tr('الاتساق'), tr('زمن (وسيط)')].map((h) => <th key={h} className="px-3 py-2 text-start font-medium">{h}</th>)}</tr>
            </thead>
            <tbody className="divide-y divide-line">
              {r.byMethod.map((m) => (
                <tr key={m.method}>
                  <td className="px-3 py-2 font-semibold">{m.label}</td>
                  <td className="px-3 py-2 tabular-nums"><Bar value={m.metrics?.accuracy ?? 0} />{pct(m.accuracy.mean)}{m.repeats > 1 && <span className="text-muted"> ± {pct(m.accuracy.std)}</span>}</td>
                  <td className="px-3 py-2 tabular-nums">{pct(m.macroF1.mean)}{m.repeats > 1 && <span className="text-muted"> ± {pct(m.macroF1.std)}</span>}</td>
                  <td className="px-3 py-2 tabular-nums">{pct(m.metrics?.weightedF1)}</td>
                  <td className="px-3 py-2 tabular-nums">{pct(m.metrics?.macro.precision)}</td>
                  <td className="px-3 py-2 tabular-nums">{pct(m.metrics?.macro.recall)}</td>
                  <td className="px-3 py-2 tabular-nums">{m.consistency === null ? '—' : pct(m.consistency)}</td>
                  <td className="px-3 py-2 tabular-nums">{m.latency.median === null ? '—' : tr('{0} ث', numberFormat.format(Math.round(m.latency.median / 100) / 10))}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      {r.comparisons.map((c) => <ComparisonCard key={`${c.a}-${c.b}`} c={c} name={name} />)}

      <Card>
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg font-semibold">{tr('التفصيل لكل فئة')}</h2>
          <div className="no-print inline-flex rounded-xl bg-surface-2 p-1">
            {r.byMethod.map((m) => (
              <button key={m.method} type="button" onClick={() => setMethod(m.method)} aria-pressed={selected?.method === m.method}
                className={cx('rounded-lg px-3 py-1 text-sm', selected?.method === m.method ? 'bg-surface font-semibold shadow-sm' : 'text-ink-2')}>{m.label}</button>
            ))}
          </div>
        </div>
        {selected?.metrics && <PerClass m={selected} name={name} />}
      </Card>

      {selected?.metrics && (
        <Card className="print-avoid-break">
          <h2 className="mb-1 text-lg font-semibold">{tr('مصفوفة الالتباس ·')}{' '}{selected.label}</h2>
          <p className="mb-4 text-sm text-muted">{tr('الصفوف الفئة الصحيحة، والأعمدة ما اختاره النموذج. القطر هو الصحيح. شدة اللون نسبة الصف.')}</p>
          <Confusion m={selected} name={name} />
        </Card>
      )}

      <Card className="print-avoid-break">
        <h2 className="mb-1 text-lg font-semibold">{tr('الدقة حسب حالة العينة')}</h2>
        <p className="mb-4 text-sm text-muted">{tr('أثر الصور غير الواضحة والأوصاف المضللة على كل طريقة.')}</p>
        <div className="relative overflow-x-auto">
          <table className="w-full min-w-[480px] text-sm">
            <thead className="bg-surface-2 text-xs text-muted">
              <tr><th className="px-3 py-2 text-start font-medium">{tr('الطريقة')}</th>{(Object.keys(CONDITION_LABEL) as Condition[]).map((c) => <th key={c} className="px-3 py-2 text-start font-medium">{CONDITION_LABEL[c]} ({numberFormat.format(r.samples.byCondition[c] ?? 0)})</th>)}</tr>
            </thead>
            <tbody className="divide-y divide-line">
              {r.byMethod.map((m) => (
                <tr key={m.method}>
                  <td className="px-3 py-2 font-semibold">{m.label}</td>
                  {(Object.keys(CONDITION_LABEL) as Condition[]).map((c) => <td key={c} className="px-3 py-2 tabular-nums">{m.conditions[c] ? pct(m.conditions[c]!.accuracy) : '—'}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-3 text-xs text-muted">
          {tr('متوسط ثقة النموذج حين يصيب مقابل حين يخطئ:')}{' '}{r.byMethod.map((m) => `${m.label} ${pct(m.confidence.whenCorrect, 0)} / ${pct(m.confidence.whenWrong, 0)}`).join(' · ')}.
        </p>
      </Card>
    </div>
  );
}

export function Bar({ value }: { value: number }) {
  return <span className="me-2 inline-block h-1.5 w-16 overflow-hidden rounded-full bg-surface-2 align-middle"><span className="block h-full rounded-full bg-brand-500" style={{ width: `${value * 100}%` }} /></span>;
}

export function Stat({ label, value, tone }: { label: string; value: number; tone?: 'emerald' | 'red' }) {
  return (
    <div className="rounded-xl bg-surface-2 p-3">
      <p className="text-xs text-muted">{label}</p>
      <p className={cx('text-2xl font-bold tabular-nums', tone === 'emerald' && 'text-emerald-700 dark:text-emerald-300', tone === 'red' && 'text-red-700 dark:text-red-300')}>{numberFormat.format(value)}</p>
    </div>
  );
}

export function PerClass({ m, name }: { m: MethodResult; name: (code: string) => string }) {
  return (
    <div className="relative overflow-x-auto">
      <table className="w-full min-w-[560px] text-sm">
        <thead className="bg-surface-2 text-xs text-muted">
          <tr>{[tr('الفئة'), tr('العينات'), 'Precision', 'Recall', 'F1'].map((h) => <th key={h} className="px-3 py-2 text-start font-medium">{h}</th>)}</tr>
        </thead>
        <tbody className="divide-y divide-line">
          {m.metrics!.perClass.map((c) => (
            <tr key={c.label}>
              <td className="px-3 py-2">{name(c.label)}</td>
              <td className="px-3 py-2 tabular-nums">{numberFormat.format(c.support)}</td>
              <td className="px-3 py-2 tabular-nums">{pct(c.precision)}</td>
              <td className="px-3 py-2 tabular-nums">{pct(c.recall)}</td>
              <td className="px-3 py-2 tabular-nums"><Bar value={c.f1 ?? 0} />{pct(c.f1)}</td>
            </tr>
          ))}
          <tr className="font-semibold">
            <td className="px-3 py-2">{tr('المتوسط (Macro)')}</td>
            <td className="px-3 py-2 tabular-nums">{numberFormat.format(m.metrics!.n)}</td>
            <td className="px-3 py-2 tabular-nums">{pct(m.metrics!.macro.precision)}</td>
            <td className="px-3 py-2 tabular-nums">{pct(m.metrics!.macro.recall)}</td>
            <td className="px-3 py-2 tabular-nums">{pct(m.metrics!.macro.f1)}</td>
          </tr>
        </tbody>
      </table>
    </div>
  );
}
