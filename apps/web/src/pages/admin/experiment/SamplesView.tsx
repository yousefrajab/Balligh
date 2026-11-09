/** SPEC page 42: labelled samples, added by hand or imported from verified reports. */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ImagePlus, Import, Trash2 } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Alert, Button, Card, SelectField, TextArea, TextField } from '../../../components/ui';
import { api, del, get, post } from '../../../lib/api';
import {
  CONDITION_LABEL, type Condition, type Sample } from '../../../lib/experiments';
import type { Category } from '../../../lib/reports';
import { errorText, numberFormat, t, tr, categoryName } from '../../../i18n';

export function SamplesView({ id, samples, locked }: { id: number; samples: Sample[]; locked: boolean }) {
  const qc = useQueryClient();
  const categories = useQuery({ queryKey: ['public', 'categories'], queryFn: () => get<{ categories: Category[] }>('/public/categories') });
  const name = (code: string) => (code === 'NOT_A_PROBLEM' ? tr('ليست مشكلة') : categories.data?.categories.find((c) => c.code === code)?.nameAr ?? code);
  const refresh = () => qc.invalidateQueries({ queryKey: ['experiments', id] });
  const [perCategory, setPerCategory] = useState(20);
  const importer = useMutation({
    mutationFn: () => post<{ added: number; skippedAiDescriptions: number }>(`/admin/experiments/${id}/import`, { perCategory }),
    onSuccess: refresh,
  });
  const remove = useMutation({ meta: { success: tr('حُذفت العينة.'), errorToast: true }, mutationFn: (sampleId: number) => del(`/admin/experiments/${id}/samples/${sampleId}`), onSuccess: refresh });
  const counts = samples.reduce<Record<string, number>>((a, s) => ({ ...a, [s.trueCategory]: (a[s.trueCategory] ?? 0) + 1 }), {});

  return (
    <div className="space-y-5">
      {samples.length < 100 && (
        <Alert tone="info">
          {tr('المنهجية تتطلب 100 عينة على الأقل موزعة بين الفئات (لديك')}{' '}{numberFormat.format(samples.length)}{tr('). كلما زادت العينات صار اختبار الدلالة أدق.')}
        </Alert>
      )}
      {!locked && (
        <div className="grid gap-5 lg:grid-cols-2">
          <AddSample id={id} categories={categories.data?.categories ?? []} onAdded={refresh} />
          <Card>
            <h2 className="mb-1 flex items-center gap-2 font-semibold"><Import className="size-5 text-brand-600" />{' '}{tr('استيراد من البلاغات الموثّقة')}</h2>
            <p className="mb-4 text-sm text-ink-2">
              {tr('الفئة الصحيحة هي ما اعتمده المراجع. تُستبعد البلاغات التي كتب الذكاء الاصطناعي وصفها، لأن ذلك الوصف مأخوذ من الصورة نفسها وليس دليلاً مستقلاً.')}
            </p>
            <div className="flex items-end gap-2">
              <TextField label={tr('حد أقصى لكل فئة')} type="number" min={1} max={200} value={perCategory} onChange={(e) => setPerCategory(Number(e.target.value))} />
              <Button variant="secondary" loading={importer.isPending} onClick={() => importer.mutate()}>{tr('استورد')}</Button>
            </div>
            {importer.data && (
              <p className="mt-3 text-sm text-ink-2">
                {tr('أُضيفت')}{' '}{numberFormat.format(importer.data.added)}{' '}{tr('عينة.')}{' '}{importer.data.skippedAiDescriptions ? tr('استُبعد {0} بلاغ وصفه آلي.', numberFormat.format(importer.data.skippedAiDescriptions)) : ''}
              </p>
            )}
            {importer.isError && <p className="mt-3 text-sm text-red-600">{errorText(importer.error)}</p>}
          </Card>
        </div>
      )}
      {locked && <Alert tone="info">{tr('العينات ثابتة بعد بدء التشغيل حتى تبقى النتائج قابلة للمقارنة.')}</Alert>}

      {samples.length > 0 && (
        <Card className="p-4">
          <p className="mb-2 text-sm font-semibold">{tr('التوزيع على الفئات')}</p>
          <div className="flex flex-wrap gap-2 text-xs">
            {Object.entries(counts).sort((a, b) => b[1] - a[1]).map(([code, n]) => (
              <span key={code} className="rounded-full bg-surface-2 px-2.5 py-1">{name(code)} · {numberFormat.format(n)}</span>
            ))}
          </div>
        </Card>
      )}

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
        {samples.map((s) => (
          <figure key={s.id} className="overflow-hidden rounded-xl border border-line bg-surface">
            <img src={s.imageUrl} alt="" loading="lazy" className="aspect-[4/3] w-full object-cover" />
            <figcaption className="space-y-1 p-2.5 text-xs">
              <p className="flex items-center justify-between gap-2 font-semibold"><span className="truncate">{name(s.trueCategory)}</span>
                {!locked && <button type="button" onClick={() => remove.mutate(s.id)} className="text-muted hover:text-red-600" aria-label={tr('حذف العينة')}><Trash2 className="size-3.5" /></button>}
              </p>
              <p className="line-clamp-2 text-ink-2">{s.description}</p>
              <p className="text-muted">{CONDITION_LABEL[s.condition]}{s.sourceReportId ? ` · ${s.notes}` : ''}</p>
            </figcaption>
          </figure>
        ))}
      </div>
    </div>
  );
}

export function AddSample({ id, categories, onAdded }: { id: number; categories: Category[]; onAdded: () => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [form, setForm] = useState({ description: '', trueCategory: '', condition: 'NORMAL' as Condition, notes: '' });
  const add = useMutation({
    mutationFn: () => {
      const fd = new FormData();
      fd.set('image', file!);
      Object.entries(form).forEach(([k, v]) => v && fd.set(k, v));
      return api(`/admin/experiments/${id}/samples`, { method: 'POST', body: fd });
    },
    onSuccess: () => { setFile(null); setForm({ ...form, description: '', notes: '' }); onAdded(); },
  });
  const submit = (e: FormEvent) => { e.preventDefault(); if (file && form.trueCategory && form.description.trim().length >= 10) add.mutate(); };
  return (
    <Card>
      <h2 className="mb-4 flex items-center gap-2 font-semibold"><ImagePlus className="size-5 text-brand-600" />{' '}{tr('إضافة عينة')}</h2>
      <form className="space-y-3" onSubmit={submit}>
        <input type="file" accept="image/*" onChange={(e) => setFile(e.target.files?.[0] ?? null)} className="block w-full text-sm file:me-3 file:rounded-lg file:border-0 file:bg-surface-2 file:px-3 file:py-2" />
        <TextArea label={tr('الوصف (كما كان سيكتبه المُبلّغ)')} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} className="min-h-20" />
        <div className="grid gap-3 sm:grid-cols-2">
          <SelectField label={tr('الفئة الصحيحة')} value={form.trueCategory} onChange={(e) => setForm({ ...form, trueCategory: e.target.value })}>
            <option value="">{tr('— اختر —')}</option>
            {categories.map((c) => <option key={c.code} value={c.code}>{categoryName(c)}</option>)}
            <option value="NOT_A_PROBLEM">{tr('ليست مشكلة')}</option>
          </SelectField>
          <SelectField label={tr('حالة العينة')} value={form.condition} onChange={(e) => setForm({ ...form, condition: e.target.value as Condition })}>
            {(Object.keys(CONDITION_LABEL) as Condition[]).map((c) => <option key={c} value={c}>{CONDITION_LABEL[c]}</option>)}
          </SelectField>
        </div>
        <TextField label={tr('ملاحظة')} optional value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
        {add.isError && <Alert tone="error">{errorText(add.error)}</Alert>}
        <Button type="submit" loading={add.isPending} disabled={!file || !form.trueCategory || form.description.trim().length < 10}>{t('common.add')}</Button>
      </form>
    </Card>
  );
}

// ───────── Results (page 43) ─────────
