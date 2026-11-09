/** Priority score: automatic, or set by hand with a reason. */
import { useMutation } from '@tanstack/react-query';
import {
  Gauge, RotateCcw } from 'lucide-react';
import { useState } from 'react';
import { Alert, Button, Card } from '../../../components/ui';
import { patch } from '../../../lib/api';
import type { ReviewDetails } from '../../../lib/review';
import { errorText, numberFormat, t, tr } from '../../../i18n';

export function PriorityCard({ d, onChanged }: { d: ReviewDetails; onChanged: () => void }) {
  const { report } = d;
  const [editing, setEditing] = useState(false);
  const [score, setScore] = useState(report.priorityScore);
  const [reason, setReason] = useState('');
  const set = useMutation({ meta: { success: tr('حُفظت الأولوية اليدوية.') }, mutationFn: () => patch(`/review/reports/${report.id}`, { priority: { score, reason } }), onSuccess: () => { setEditing(false); setReason(''); onChanged(); } });
  const reset = useMutation({ meta: { success: tr('عادت الأولوية للحساب التلقائي.'), errorToast: true }, mutationFn: () => patch(`/review/reports/${report.id}`, { priority: null }), onSuccess: onChanged });

  return (
    <Card>
      <h2 className="mb-3 flex items-center gap-2 text-lg font-semibold"><Gauge className="size-5 text-brand-600" />{' '}{tr('الأولوية')}</h2>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <span className="text-4xl font-bold tabular-nums">{numberFormat.format(report.priorityScore)}</span>
          <span className="text-muted"> / 100</span>
          <p className="mt-1 text-sm text-ink-2">{t(`priority.${report.priorityLevel}`)} · {report.priorityOverride ? tr('محدّدة يدوياً') : tr('محسوبة تلقائياً')}</p>
        </div>
        {!editing && (
          report.priorityOverride
            ? <Button size="sm" variant="secondary" loading={reset.isPending} onClick={() => reset.mutate()}><RotateCcw className="size-4" />{' '}{tr('العودة للحساب التلقائي')}</Button>
            : <Button size="sm" variant="secondary" className="whitespace-nowrap" onClick={() => setEditing(true)}>{tr('تعديل يدوي')}</Button>
        )}
      </div>
      <div className="mt-3 h-2 overflow-hidden rounded-full bg-surface-2">
        <span className="block h-full rounded-full bg-brand-500" style={{ width: `${report.priorityScore}%` }} />
      </div>
      {!report.priorityOverride && !editing && (
        <p className="mt-3 text-xs leading-5 text-muted">{tr('تُحسب من الخطورة، ووزن الفئة، وعدد التأكيدات، وحداثة البلاغ، ونوع الموقع (المخيمات ومواقع النزوح أعلى).')}</p>
      )}
      {editing && (
        <form className="mt-4 space-y-3 rounded-xl border border-line p-3" onSubmit={(e) => { e.preventDefault(); set.mutate(); }}>
          <label className="block">
            <span className="flex justify-between text-sm text-muted"><span>{tr('الدرجة الجديدة')}</span><b className="text-ink">{numberFormat.format(score)}</b></span>
            <input type="range" aria-label={tr('درجة الأولوية الجديدة')} min={0} max={100} value={score} onChange={(e) => setScore(Number(e.target.value))} className="w-full accent-brand-600" />
          </label>
          <label className="block">
            <span className="mb-1 block text-sm text-muted">{tr('السبب (يُحفظ في سجل العمليات)')}</span>
            <input value={reason} onChange={(e) => setReason(e.target.value)} minLength={3} maxLength={300} required placeholder={tr('مثال: قرب مدرسة')}
              className="h-10 w-full rounded-xl border border-line bg-surface px-3 text-sm" />
          </label>
          {set.isError && <Alert tone="error">{errorText(set.error)}</Alert>}
          <div className="flex gap-2">
            <Button size="sm" type="submit" loading={set.isPending} disabled={reason.trim().length < 3}>{t('common.save')}</Button>
            <Button size="sm" type="button" variant="ghost" onClick={() => setEditing(false)}>{t('common.cancel')}</Button>
          </div>
        </form>
      )}
    </Card>
  );
}

// ───────── AI suggestion ─────────
