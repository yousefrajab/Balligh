import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FlaskConical, Plus } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { Alert, Button, Card, cx, Modal, PageHeader, SelectField, TextArea, TextField } from '../../components/ui';
import { ListSkeleton } from '../../components/brand';
import { get, post } from '../../lib/api';
import { METHOD_LABEL, STATUS_LABEL, type Experiment, type Method, type Progress } from '../../lib/experiments';
import { dateFormat, errorText, numberFormat, t, tr } from '../../i18n';
import { EmptyArt } from '../../components/illustrations';

type Row = Experiment & { samplesCount: number; runsCount: number; progress: Progress };

/** SPEC page 41: the research experiments. */
export function ExperimentsPage() {
  const [creating, setCreating] = useState(false);
  const q = useQuery({ queryKey: ['experiments'], queryFn: () => get<{ experiments: Row[] }>('/admin/experiments') });
  return (
    <>
      <PageHeader title={tr('التجربة البحثية')}
        subtitle={tr('هل يحسّن إضافة الوصف النصي إلى الصورة دقة تصنيف Gemini؟ عيّنات مصنّفة مسبقاً، تُشغَّل بكل طريقة، وتُقارن النتائج إحصائياً.')}
        actions={<Button onClick={() => setCreating(true)}><Plus className="size-5" />{' '}{tr('تجربة جديدة')}</Button>} />
      {q.isLoading && <ListSkeleton variant="cards" count={6} />}
      {q.isError && <Alert tone="error">{errorText(q.error)}</Alert>}
      {q.data?.experiments.length === 0 && (
        <Card className="flex flex-col items-center py-12 text-center">
          <EmptyArt Icon={FlaskConical} />
          <p className="mt-4 font-semibold">{tr('لا تجارب بعد')}</p>
          <p className="mt-1 max-w-md text-sm text-ink-2">{tr('أنشئ تجربة، أضف عينات (صورة + وصف + الفئة الصحيحة) أو استوردها من البلاغات الموثّقة، ثم شغّلها.')}</p>
        </Card>
      )}
      <div className="grid gap-4 md:grid-cols-2">
        {q.data?.experiments.map((e) => (
          <Link key={e.id} to={`/app/admin/experiments/${e.id}`} className="block rounded-card border border-line bg-surface p-5 hover:border-brand-300">
            <div className="flex items-start justify-between gap-3">
              <h2 className="font-semibold">{e.name}</h2>
              <span className={cx('shrink-0 rounded-full px-2.5 py-0.5 text-xs font-semibold',
                e.status === 'DONE' ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-200'
                  : e.status === 'RUNNING' ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-200'
                    : e.status === 'FAILED' ? 'bg-red-100 text-red-800 dark:bg-red-950/60 dark:text-red-200' : 'bg-surface-2 text-ink-2')}>
                {STATUS_LABEL[e.status]}
              </span>
            </div>
            <p className="mt-1 text-sm text-ink-2">{e.methods.map((m) => METHOD_LABEL[m]).join(' · ')}</p>
            <p className="mt-2 text-xs text-muted">
              {numberFormat.format(e.samplesCount)}{' '}{tr('عينة ·')}{' '}{numberFormat.format(e.repeats)}{' '}{tr('تكرار ·')}{' '}<span dir="ltr">{e.model}</span>{e.thinking === 'low' ? tr(' (تفكير منخفض)') : ''} · {dateFormat.format(new Date(e.createdAt))}
            </p>
            {e.progress.total > 0 && (
              <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-surface-2">
                <span className="block h-full rounded-full bg-brand-500" style={{ width: `${(e.progress.done / e.progress.total) * 100}%` }} />
              </div>
            )}
          </Link>
        ))}
      </div>
      {creating && <CreateModal onClose={() => setCreating(false)} />}
    </>
  );
}

function CreateModal({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [form, setForm] = useState({ name: '', description: '', model: 'gemini-3.5-flash', repeats: 1, thinking: 'default' as 'default' | 'low', methods: ['IMAGE', 'IMAGE_TEXT'] as Method[] });
  const create = useMutation({
    meta: { success: tr('أُنشئت التجربة.') },
    mutationFn: () => post<{ experiment: Experiment }>('/admin/experiments', form),
    onSuccess: ({ experiment }) => { qc.invalidateQueries({ queryKey: ['experiments'] }); navigate(`/app/admin/experiments/${experiment.id}`); },
  });
  const toggle = (m: Method) => setForm({ ...form, methods: form.methods.includes(m) ? form.methods.filter((x) => x !== m) : [...form.methods, m] });
  return (
    <Modal title={tr('تجربة جديدة')} onClose={onClose} wide>
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); create.mutate(); }}>
        <TextField label={tr('الاسم')} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder={tr('مثال: الصورة مقابل الصورة والوصف — نوفمبر 2026')} autoFocus />
        <TextArea label={tr('الوصف')} optional value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} className="min-h-20" />
        <fieldset>
          <legend className="mb-2 text-sm font-medium text-ink-2">{tr('الطرق المقارنة (اثنتان على الأقل)')}</legend>
          <div className="flex flex-wrap gap-2">
            {(Object.keys(METHOD_LABEL) as Method[]).map((m) => (
              <button key={m} type="button" aria-pressed={form.methods.includes(m)} onClick={() => toggle(m)}
                className={cx('rounded-full border px-4 py-1.5 text-sm font-medium', form.methods.includes(m) ? 'border-brand-500 bg-brand-50 text-brand-800 dark:bg-brand-900/40 dark:text-brand-200' : 'border-line text-ink-2')}>
                {METHOD_LABEL[m]}
              </button>
            ))}
          </div>
        </fieldset>
        <div className="grid gap-4 sm:grid-cols-3">
          <TextField label={tr('النموذج')} dir="ltr" value={form.model} onChange={(e) => setForm({ ...form, model: e.target.value })} />
          <SelectField label={tr('التكرار (للاتساق)')} value={form.repeats} onChange={(e) => setForm({ ...form, repeats: Number(e.target.value) })}>
            {[1, 2, 3].map((n) => <option key={n} value={n}>{numberFormat.format(n)}</option>)}
          </SelectField>
          <SelectField label={tr('مستوى التفكير')} value={form.thinking} onChange={(e) => setForm({ ...form, thinking: e.target.value as 'default' | 'low' })}
            hint={tr('المنخفض أسرع بكثير؛ سجّله في التقرير.')}>
            <option value="default">{tr('افتراضي')}</option>
            <option value="low">{tr('منخفض')}</option>
          </SelectField>
        </div>
        <p className="text-xs text-muted">{tr('درجة الحرارة 0 لكل الطرق، والتعليمات نفسها، حتى يكون الفرق الوحيد هو المدخلات.')}</p>
        {create.isError && <Alert tone="error">{errorText(create.error)}</Alert>}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>{t('common.cancel')}</Button>
          <Button type="submit" loading={create.isPending} disabled={form.name.trim().length < 3 || form.methods.length < 2}>{t('common.create')}</Button>
        </div>
      </form>
    </Modal>
  );
}
