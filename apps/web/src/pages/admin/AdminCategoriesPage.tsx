import { categorySchema } from '@balligh/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Pencil, Plus } from 'lucide-react';
import { useState } from 'react';
import { Alert, Button, Card, Checkbox, cx, Modal, PageHeader, TextArea, TextField } from '../../components/ui';
import { ListSkeleton } from '../../components/brand';
import { useFormErrors } from '../../hooks/useFormErrors';
import { get, patch, post } from '../../lib/api';
import type { AdminCategory } from '../../lib/admin';
import { errorText, numberFormat, t, tr } from '../../i18n';

/**
 * SPEC page 36: problem categories. Gemini chooses among the active ones, and the default severity
 * weight feeds the priority score (changing it re-scores open reports in that category).
 */
export function AdminCategoriesPage() {
  const qc = useQueryClient();
  const [editing, setEditing] = useState<AdminCategory | 'new' | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const q = useQuery({ queryKey: ['admin', 'categories'], queryFn: () => get<{ categories: AdminCategory[] }>('/admin/categories') });

  return (
    <>
      <PageHeader title={tr('فئات المشكلات')} subtitle={tr('يختار Gemini من الفئات المفعّلة، ووزن الخطورة يدخل في حساب الأولوية.')}
        actions={<Button onClick={() => setEditing('new')}><Plus className="size-5" />{' '}{tr('فئة جديدة')}</Button>} />
      {notice && <div className="mb-4"><Alert tone="success">{notice}</Alert></div>}
      {q.isLoading && <ListSkeleton />}
      {q.isError && <Alert tone="error">{errorText(q.error)}</Alert>}
      {q.data && (
        <Card className="overflow-hidden p-0">
          <div className="relative overflow-x-auto">
            <table className="w-full min-w-[720px] text-sm">
              <thead className="bg-surface-2 text-xs text-muted">
                <tr>
                  <th className="px-4 py-3 text-start font-medium">{tr('الفئة')}</th>
                  <th className="px-4 py-3 text-start font-medium">{tr('الرمز')}</th>
                  <th className="px-4 py-3 text-start font-medium">{tr('وزن الخطورة')}</th>
                  <th className="px-4 py-3 text-start font-medium">{tr('البلاغات')}</th>
                  <th className="px-4 py-3 text-start font-medium">{tr('الحالة')}</th>
                  <th className="px-4 py-3"><span className="sr-only">{tr('تعديل')}</span></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {q.data.categories.map((c) => (
                  <tr key={c.id} className={cx(!c.isActive && 'opacity-55')}>
                    <td className="px-4 py-3">
                      <span className="flex items-center gap-2.5">
                        <span className="size-4 shrink-0 rounded-full" style={{ background: c.color }} aria-hidden />
                        <span><span className="block font-medium">{c.nameAr}</span><span className="text-xs text-muted">{c.nameEn}</span></span>
                      </span>
                    </td>
                    <td className="px-4 py-3 font-mono text-xs" dir="ltr">{c.code}</td>
                    <td className="px-4 py-3">
                      <span className="flex items-center gap-2">
                        <span className="h-1.5 w-20 overflow-hidden rounded-full bg-surface-2"><span className="block h-full bg-brand-500" style={{ width: `${c.severityWeight * 100}%` }} /></span>
                        <span className="tabular-nums">{numberFormat.format(c.severityWeight)}</span>
                      </span>
                    </td>
                    <td className="px-4 py-3 tabular-nums">{numberFormat.format(c.reportsCount)}</td>
                    <td className="px-4 py-3 text-xs">{c.isActive ? t('common.active') : tr('موقوفة')}</td>
                    <td className="px-4 py-3 text-end"><Button size="sm" variant="ghost" onClick={() => setEditing(c)} aria-label={tr('تعديل {0}', c.nameAr)}><Pencil className="size-4" /></Button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
      {editing && (
        <CategoryModal category={editing === 'new' ? null : editing} onClose={() => setEditing(null)}
          onSaved={(msg) => { setEditing(null); setNotice(msg); qc.invalidateQueries({ queryKey: ['admin', 'categories'] }); qc.invalidateQueries({ queryKey: ['public', 'categories'] }); }} />
      )}
    </>
  );
}

function CategoryModal({ category, onClose, onSaved }: { category: AdminCategory | null; onClose: () => void; onSaved: (msg: string) => void }) {
  const errors = useFormErrors();
  const [form, setForm] = useState({
    code: category?.code ?? '', nameAr: category?.nameAr ?? '', nameEn: category?.nameEn ?? '', descriptionAr: category?.descriptionAr ?? '',
    icon: category?.icon ?? 'circle-help', color: category?.color ?? '#225f44', severityWeight: category?.severityWeight ?? 0.5,
    sortOrder: category?.sortOrder ?? 50, isActive: category?.isActive ?? true,
  });
  const save = useMutation({
    mutationFn: () => {
      const { code: _code, ...rest } = form;
      return category ? patch<{ reportsRecomputed: number }>(`/admin/categories/${category.id}`, rest) : post('/admin/categories', form);
    },
    onSuccess: (r) => {
      const n = (r as { reportsRecomputed?: number }).reportsRecomputed;
      onSaved(category ? tr('حُفظت الفئة.{0}', n ? tr(' أُعيد حساب أولوية {0} بلاغ مفتوح.', numberFormat.format(n)) : '') : tr('أُضيفت الفئة. سيبدأ Gemini باستخدامها في البلاغات الجديدة.'));
    },
    onError: errors.fromApi,
  });
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value });

  return (
    <Modal title={category ? tr('تعديل «{0}»', category.nameAr) : tr('فئة جديدة')} onClose={onClose} wide>
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); if (errors.validate(categorySchema, form)) save.mutate(); }}>
        <div className="grid gap-4 sm:grid-cols-3">
          <TextField label={tr('الرمز')} dir="ltr" value={form.code} onChange={set('code')} error={errors.fields.code} disabled={!!category}
            hint={category ? tr('لا يتغير بعد الإنشاء') : tr('مثل SHELTER_DAMAGE')} />
          <TextField label={tr('الاسم بالعربية')} value={form.nameAr} onChange={set('nameAr')} error={errors.fields.nameAr} />
          <TextField label={tr('الاسم بالإنجليزية')} dir="ltr" value={form.nameEn} onChange={set('nameEn')} error={errors.fields.nameEn} />
        </div>
        <TextArea label={tr('الوصف')} optional value={form.descriptionAr} onChange={set('descriptionAr')} className="min-h-20"
          hint={tr('يُرسل إلى Gemini ليفهم الفئة؛ اكتب ما يميزها عن غيرها.')} />
        <div className="grid gap-4 sm:grid-cols-3">
          <label className="block space-y-1.5">
            <span className="block text-sm font-medium text-ink-2">{tr('اللون')}</span>
            <input type="color" value={form.color} onChange={set('color')} className="h-11 w-full cursor-pointer rounded-xl border border-line bg-surface p-1" />
          </label>
          <label className="block space-y-1.5 sm:col-span-2">
            <span className="flex justify-between text-sm font-medium text-ink-2"><span>{tr('وزن الخطورة الافتراضي')}</span><b className="text-ink">{numberFormat.format(form.severityWeight)}</b></span>
            <input type="range" min={0} max={1} step={0.05} value={form.severityWeight} onChange={(e) => setForm({ ...form, severityWeight: Number(e.target.value) })} className="w-full accent-brand-600" />
            <span className="block text-xs text-muted">{tr('كم تُعد هذه المشكلة خطيرة عادةً (0 بسيطة، 1 خطر داهم).')}</span>
          </label>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField label={tr('الترتيب')} type="number" min={0} max={999} value={form.sortOrder} onChange={(e) => setForm({ ...form, sortOrder: Number(e.target.value) })} />
          <TextField label={tr('الأيقونة (Lucide)')} dir="ltr" value={form.icon} onChange={set('icon')} error={errors.fields.icon} />
        </div>
        <Checkbox label={tr('مفعّلة (يقترحها Gemini ويختارها المُبلّغون)')} checked={form.isActive} onChange={(e) => setForm({ ...form, isActive: e.target.checked })} />
        {errors.general && <Alert tone="error">{errors.general}</Alert>}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>{t('common.cancel')}</Button>
          <Button type="submit" loading={save.isPending}>{category ? t('common.save') : t('common.create')}</Button>
        </div>
      </form>
    </Modal>
  );
}
