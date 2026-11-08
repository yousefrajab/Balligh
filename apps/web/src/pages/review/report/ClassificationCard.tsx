/** Correcting the category and severity; priority is recomputed. */
import { SEVERITIES, type Severity } from '@balligh/shared';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Alert, Button, Card, cx } from '../../../components/ui';
import { get, patch } from '../../../lib/api';
import type { Category } from '../../../lib/reports';
import type { ReviewDetails } from '../../../lib/review';
import { errorText, t } from '../../../i18n';

export function ClassificationCard({ d, onChanged }: { d: ReviewDetails; onChanged: () => void }) {
  const { report } = d;
  const [category, setCategory] = useState(report.category?.code ?? '');
  const [severity, setSeverity] = useState<Severity | ''>(report.severity ?? '');
  const categories = useQuery({ queryKey: ['public', 'categories'], queryFn: () => get<{ categories: Category[] }>('/public/categories') });
  const dirty = category !== (report.category?.code ?? '') || severity !== (report.severity ?? '');
  const m = useMutation({
    mutationFn: () => patch(`/review/reports/${report.id}`, { ...(category ? { categoryCode: category } : {}), ...(severity ? { severity } : {}) }),
    onSuccess: onChanged,
  });

  return (
    <Card>
      <h2 className="mb-4 text-lg font-semibold">التصنيف والخطورة</h2>
      <div className="space-y-3">
        <label className="block">
          <span className="mb-1 block text-sm text-muted">الفئة</span>
          <select value={category} onChange={(e) => setCategory(e.target.value)} className="h-10 w-full rounded-xl border border-line bg-surface px-3 text-sm">
            {!category && <option value="">— اختر —</option>}
            {categories.data?.categories.map((c) => <option key={c.code} value={c.code}>{c.nameAr}</option>)}
          </select>
        </label>
        <div>
          <span className="mb-1 block text-sm text-muted">الخطورة</span>
          <div className="grid grid-cols-4 gap-1.5" role="radiogroup" aria-label="الخطورة">
            {SEVERITIES.map((s) => (
              <button key={s} type="button" role="radio" aria-checked={severity === s} onClick={() => setSeverity(s)}
                className={cx('h-9 rounded-lg border text-sm font-medium', severity === s ? 'border-brand-500 bg-brand-50 text-brand-800 dark:bg-brand-900/40 dark:text-brand-200' : 'border-line text-ink-2 hover:border-brand-300')}>
                {t(`severity.${s}`)}
              </button>
            ))}
          </div>
        </div>
        {m.isError && <Alert tone="error">{errorText(m.error)}</Alert>}
        {m.isSuccess && !dirty && <p className="text-sm text-emerald-700 dark:text-emerald-300">حُفظ التعديل وأُعيد حساب الأولوية.</p>}
        <Button size="sm" disabled={!dirty} loading={m.isPending} onClick={() => m.mutate()}>{t('common.save')}</Button>
      </div>
    </Card>
  );
}

// ───────── Priority (automatic or manual with a reason) ─────────
