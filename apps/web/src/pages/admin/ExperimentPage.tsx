import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowRight, Download, ImagePlus, Import, Play, Printer, RotateCcw, Trash2 } from 'lucide-react';
import { useState, type FormEvent, type ReactNode } from 'react';
import { Link, useParams } from 'react-router';
import { Alert, Button, buttonClass, Card, cx, SelectField, Spinner, TextArea, TextField } from '../../components/ui';
import { api, del, get, post } from '../../lib/api';
import {
  CONDITION_LABEL, METHOD_LABEL, pct, STATUS_LABEL, type Comparison, type Condition, type Experiment, type Method, type MethodResult,
  type Progress, type Results, type Sample,
} from '../../lib/experiments';
import type { Category } from '../../lib/reports';
import { errorText, numberFormat, t } from '../../i18n';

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
  const run = useMutation({ mutationFn: () => post(`/admin/experiments/${id}/run`), onSuccess: () => qc.invalidateQueries({ queryKey: ['experiments'] }) });
  const retry = useMutation({ mutationFn: () => post(`/admin/experiments/${id}/retry-failed`), onSuccess: () => qc.invalidateQueries({ queryKey: ['experiments'] }) });

  if (q.isLoading) return <Spinner />;
  if (q.isError) return <Alert tone="error">{errorText(q.error)}</Alert>;
  const { experiment: e, progress: p, samples } = q.data!;
  const started = p.total > 0;
  const done = e.status === 'DONE';
  const resumable = started && !p.running && p.done < p.total;
  const showResults = tab === 'results' || (done && tab !== 'samples');

  return (
    <>
      <Link to="/app/admin/experiments" className="no-print mb-4 inline-flex items-center gap-1 text-sm font-medium text-ink-2 hover:text-ink"><ArrowRight className="size-4" /> التجارب</Link>
      <div className="mb-5 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold sm:text-3xl">{e.name}</h1>
          <p className="mt-1 text-sm text-ink-2">
            {e.methods.map((m) => METHOD_LABEL[m]).join(' مقابل ')} · <span dir="ltr">{e.model}</span> · حرارة {numberFormat.format(e.temperature)} ·
            {' '}{e.thinking === 'low' ? 'تفكير منخفض' : 'تفكير افتراضي'} · {numberFormat.format(e.repeats)} تكرار · {STATUS_LABEL[e.status]}
          </p>
          {e.description && <p className="mt-1 max-w-3xl text-sm text-muted">{e.description}</p>}
        </div>
        <div className="no-print flex flex-wrap gap-2">
          {!started && <Button onClick={() => run.mutate()} loading={run.isPending} disabled={!samples.length}><Play className="size-4" /> شغّل التجربة</Button>}
          {resumable && <Button onClick={() => run.mutate()} loading={run.isPending}><RotateCcw className="size-4" /> استئناف</Button>}
          {!p.running && p.failed > 0 && !resumable && (
            <Button variant="secondary" onClick={() => retry.mutate()} loading={retry.isPending}><RotateCcw className="size-4" /> أعد الفاشلة ({numberFormat.format(p.failed)})</Button>
          )}
          {started && <a href={`/api/v1/admin/experiments/${id}/results.csv`} className={buttonClass('secondary', 'md')} download><Download className="size-4" /> CSV</a>}
          {done && <button type="button" onClick={() => { setTab('results'); setTimeout(() => window.print(), 300); }} className={buttonClass('secondary', 'md')}><Printer className="size-4" /> PDF</button>}
        </div>
      </div>

      {(run.isError || retry.isError) && <div className="mb-4"><Alert tone="error">{errorText(run.error ?? retry.error)}</Alert></div>}
      {p.running && <p className="no-print mb-3 text-xs text-muted">تُرسل الطلبات بمعدل محدود حسب حصة Gemini (من الإعدادات)، ويُعاد الطلب تلقائياً عند تجاوز الحصة بدل احتسابه خطأ.</p>}
      {e.error && !p.running && <div className="mb-4"><Alert tone="error">{e.error}</Alert></div>}
      {started && (
        <Card className="no-print mb-5 p-4">
          <div className="flex items-center justify-between text-sm">
            <span className="font-medium">{p.running ? 'جارٍ التشغيل…' : done ? 'اكتمل التشغيل' : 'متوقف'}</span>
            <span className="tabular-nums text-ink-2">{numberFormat.format(p.done)} / {numberFormat.format(p.total)} تصنيف{p.failed ? ` · ${numberFormat.format(p.failed)} فشل` : ''}</span>
          </div>
          <div className="mt-2 h-2 overflow-hidden rounded-full bg-surface-2">
            <span className={cx('block h-full rounded-full', p.running ? 'bg-amber-500' : 'bg-brand-500')} style={{ width: `${p.total ? (p.done / p.total) * 100 : 0}%` }} />
          </div>
        </Card>
      )}

      <div className="no-print mb-5 flex gap-1 border-b border-line" role="tablist">
        {([['samples', `العينات (${numberFormat.format(samples.length)})`], ['results', 'النتائج']] as const).map(([k, label]) => (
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

function SamplesView({ id, samples, locked }: { id: number; samples: Sample[]; locked: boolean }) {
  const qc = useQueryClient();
  const categories = useQuery({ queryKey: ['public', 'categories'], queryFn: () => get<{ categories: Category[] }>('/public/categories') });
  const name = (code: string) => (code === 'NOT_A_PROBLEM' ? 'ليست مشكلة' : categories.data?.categories.find((c) => c.code === code)?.nameAr ?? code);
  const refresh = () => qc.invalidateQueries({ queryKey: ['experiments', id] });
  const [perCategory, setPerCategory] = useState(20);
  const importer = useMutation({
    mutationFn: () => post<{ added: number; skippedAiDescriptions: number }>(`/admin/experiments/${id}/import`, { perCategory }),
    onSuccess: refresh,
  });
  const remove = useMutation({ mutationFn: (sampleId: number) => del(`/admin/experiments/${id}/samples/${sampleId}`), onSuccess: refresh });
  const counts = samples.reduce<Record<string, number>>((a, s) => ({ ...a, [s.trueCategory]: (a[s.trueCategory] ?? 0) + 1 }), {});

  return (
    <div className="space-y-5">
      {samples.length < 100 && (
        <Alert tone="info">
          المنهجية تتطلب 100 عينة على الأقل موزعة بين الفئات (لديك {numberFormat.format(samples.length)}). كلما زادت العينات صار اختبار الدلالة أدق.
        </Alert>
      )}
      {!locked && (
        <div className="grid gap-5 lg:grid-cols-2">
          <AddSample id={id} categories={categories.data?.categories ?? []} onAdded={refresh} />
          <Card>
            <h2 className="mb-1 flex items-center gap-2 font-semibold"><Import className="size-5 text-brand-600" /> استيراد من البلاغات الموثّقة</h2>
            <p className="mb-4 text-sm text-ink-2">
              الفئة الصحيحة هي ما اعتمده المراجع. تُستبعد البلاغات التي كتب الذكاء الاصطناعي وصفها، لأن ذلك الوصف مأخوذ من الصورة نفسها وليس دليلاً مستقلاً.
            </p>
            <div className="flex items-end gap-2">
              <TextField label="حد أقصى لكل فئة" type="number" min={1} max={200} value={perCategory} onChange={(e) => setPerCategory(Number(e.target.value))} />
              <Button variant="secondary" loading={importer.isPending} onClick={() => importer.mutate()}>استورد</Button>
            </div>
            {importer.data && (
              <p className="mt-3 text-sm text-ink-2">
                أُضيفت {numberFormat.format(importer.data.added)} عينة. {importer.data.skippedAiDescriptions ? `استُبعد ${numberFormat.format(importer.data.skippedAiDescriptions)} بلاغ وصفه آلي.` : ''}
              </p>
            )}
            {importer.isError && <p className="mt-3 text-sm text-red-600">{errorText(importer.error)}</p>}
          </Card>
        </div>
      )}
      {locked && <Alert tone="info">العينات ثابتة بعد بدء التشغيل حتى تبقى النتائج قابلة للمقارنة.</Alert>}

      {samples.length > 0 && (
        <Card className="p-4">
          <p className="mb-2 text-sm font-semibold">التوزيع على الفئات</p>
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
                {!locked && <button type="button" onClick={() => remove.mutate(s.id)} className="text-muted hover:text-red-600" aria-label="حذف العينة"><Trash2 className="size-3.5" /></button>}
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

function AddSample({ id, categories, onAdded }: { id: number; categories: Category[]; onAdded: () => void }) {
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
      <h2 className="mb-4 flex items-center gap-2 font-semibold"><ImagePlus className="size-5 text-brand-600" /> إضافة عينة</h2>
      <form className="space-y-3" onSubmit={submit}>
        <input type="file" accept="image/*" onChange={(e) => setFile(e.target.files?.[0] ?? null)} className="block w-full text-sm file:me-3 file:rounded-lg file:border-0 file:bg-surface-2 file:px-3 file:py-2" />
        <TextArea label="الوصف (كما كان سيكتبه المُبلّغ)" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} className="min-h-20" />
        <div className="grid gap-3 sm:grid-cols-2">
          <SelectField label="الفئة الصحيحة" value={form.trueCategory} onChange={(e) => setForm({ ...form, trueCategory: e.target.value })}>
            <option value="">— اختر —</option>
            {categories.map((c) => <option key={c.code} value={c.code}>{c.nameAr}</option>)}
            <option value="NOT_A_PROBLEM">ليست مشكلة</option>
          </SelectField>
          <SelectField label="حالة العينة" value={form.condition} onChange={(e) => setForm({ ...form, condition: e.target.value as Condition })}>
            {(Object.keys(CONDITION_LABEL) as Condition[]).map((c) => <option key={c} value={c}>{CONDITION_LABEL[c]}</option>)}
          </SelectField>
        </div>
        <TextField label="ملاحظة" optional value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
        {add.isError && <Alert tone="error">{errorText(add.error)}</Alert>}
        <Button type="submit" loading={add.isPending} disabled={!file || !form.trueCategory || form.description.trim().length < 10}>{t('common.add')}</Button>
      </form>
    </Card>
  );
}

// ───────── Results (page 43) ─────────

function ResultsView({ id, live }: { id: number; live: boolean }) {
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
      <div className="print-only mb-2 text-sm">منصة بلّغ · نتائج التجربة البحثية · {numberFormat.format(r.samples.total)} عينة</div>

      <Card>
        <h2 className="mb-1 text-lg font-semibold">المقارنة العامة</h2>
        <p className="mb-4 text-sm text-muted">التكرار الأول لكل طريقة؛ «± » الانحراف المعياري عبر التكرارات.</p>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[680px] text-sm">
            <thead className="bg-surface-2 text-xs text-muted">
              <tr>{['الطريقة', 'Accuracy', 'Macro F1', 'Weighted F1', 'Macro Precision', 'Macro Recall', 'الاتساق', 'زمن (وسيط)'].map((h) => <th key={h} className="px-3 py-2 text-start font-medium">{h}</th>)}</tr>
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
                  <td className="px-3 py-2 tabular-nums">{m.latency.median === null ? '—' : `${numberFormat.format(Math.round(m.latency.median / 100) / 10)} ث`}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      {r.comparisons.map((c) => <ComparisonCard key={`${c.a}-${c.b}`} c={c} name={name} />)}

      <Card>
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg font-semibold">التفصيل لكل فئة</h2>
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
          <h2 className="mb-1 text-lg font-semibold">مصفوفة الالتباس · {selected.label}</h2>
          <p className="mb-4 text-sm text-muted">الصفوف الفئة الصحيحة، والأعمدة ما اختاره النموذج. القطر هو الصحيح. شدة اللون نسبة الصف.</p>
          <Confusion m={selected} name={name} />
        </Card>
      )}

      <Card className="print-avoid-break">
        <h2 className="mb-1 text-lg font-semibold">الدقة حسب حالة العينة</h2>
        <p className="mb-4 text-sm text-muted">أثر الصور غير الواضحة والأوصاف المضللة على كل طريقة.</p>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[480px] text-sm">
            <thead className="bg-surface-2 text-xs text-muted">
              <tr><th className="px-3 py-2 text-start font-medium">الطريقة</th>{(Object.keys(CONDITION_LABEL) as Condition[]).map((c) => <th key={c} className="px-3 py-2 text-start font-medium">{CONDITION_LABEL[c]} ({numberFormat.format(r.samples.byCondition[c] ?? 0)})</th>)}</tr>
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
          متوسط ثقة النموذج حين يصيب مقابل حين يخطئ: {r.byMethod.map((m) => `${m.label} ${pct(m.confidence.whenCorrect, 0)} / ${pct(m.confidence.whenWrong, 0)}`).join(' · ')}.
        </p>
      </Card>
    </div>
  );
}

function Bar({ value }: { value: number }) {
  return <span className="me-2 inline-block h-1.5 w-16 overflow-hidden rounded-full bg-surface-2 align-middle"><span className="block h-full rounded-full bg-brand-500" style={{ width: `${value * 100}%` }} /></span>;
}

function ComparisonCard({ c, name }: { c: Comparison; name: (code: string) => string }) {
  const m = c.mcnemar;
  const better = m.onlyB > m.onlyA ? c.bLabel : m.onlyA > m.onlyB ? c.aLabel : null;
  const fixed = c.changed.filter((x) => x.effect === 'fixed');
  const broke = c.changed.filter((x) => x.effect === 'broke');
  return (
    <Card className="print-avoid-break">
      <h2 className="text-lg font-semibold">{c.aLabel} مقابل {c.bLabel}</h2>
      <p className="mt-1 text-sm text-muted">اختبار McNemar على العينات نفسها: يقيس هل الفرق بين الطريقتين حقيقي أم صدفة.</p>
      <div className="mt-4 grid gap-3 sm:grid-cols-4">
        <Stat label={`أصابت ${c.bLabel} فقط`} value={m.onlyB} tone="emerald" />
        <Stat label={`أصابت ${c.aLabel} فقط`} value={m.onlyA} tone="red" />
        <Stat label="أصابتا معاً" value={m.bothRight} />
        <Stat label="أخطأتا معاً" value={m.bothWrong} />
      </div>
      <p className={cx('mt-4 rounded-xl p-3 text-sm', m.significant ? 'bg-emerald-50 text-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-100' : 'bg-surface-2 text-ink-2')}>
        {m.test === 'exact' ? 'اختبار ذو حدين دقيق' : <>كاي تربيع = <bdi dir="ltr">{m.statistic}</bdi></>} · قيمة p = <bdi dir="ltr">{m.pValue}</bdi>.{' '}
        {m.significant
          ? <>الفرق <b>دال إحصائياً</b> (p &lt; 0.05){better ? `، لصالح «${better}».` : '.'}</>
          : <>الفرق <b>غير دال إحصائياً</b> عند 0.05{m.onlyA + m.onlyB < 10 ? '؛ عدد الحالات المختلفة قليل، وزيادة العينات قد تحسم النتيجة.' : '.'}</>}
      </p>
      {(fixed.length > 0 || broke.length > 0) && (
        <div className="mt-5 grid gap-5 lg:grid-cols-2">
          <CaseList title={`صحّحها الوصف (${numberFormat.format(fixed.length)})`} tone="emerald" cases={fixed} c={c} name={name} />
          <CaseList title={`أفسدها الوصف (${numberFormat.format(broke.length)})`} tone="red" cases={broke} c={c} name={name} />
        </div>
      )}
    </Card>
  );
}

function CaseList({ title, tone, cases, c, name }: { title: string; tone: 'emerald' | 'red'; cases: Comparison['changed']; c: Comparison; name: (code: string) => string }) {
  return (
    <div>
      <h3 className={cx('mb-2 text-sm font-semibold', tone === 'emerald' ? 'text-emerald-700 dark:text-emerald-300' : 'text-red-700 dark:text-red-300')}>{title}</h3>
      {cases.length === 0 ? <p className="text-sm text-muted">لا حالات.</p> : (
        <ul className="space-y-2">
          {cases.slice(0, 8).map((x) => (
            <li key={x.sampleId} className="flex gap-3 rounded-xl bg-surface-2 p-2 text-xs">
              <img src={x.imageUrl} alt="" className="size-14 shrink-0 rounded-lg object-cover" />
              <div className="min-w-0">
                <p className="line-clamp-2 text-ink-2">{x.description}</p>
                <p className="mt-1">الصحيح: <b>{name(x.truth)}</b> · {c.aLabel}: {name(x.a)} · {c.bLabel}: {name(x.b)}</p>
                {x.condition !== 'NORMAL' && <p className="text-muted">{CONDITION_LABEL[x.condition]}</p>}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Stat({ label, value, tone }: { label: string; value: number; tone?: 'emerald' | 'red' }) {
  return (
    <div className="rounded-xl bg-surface-2 p-3">
      <p className="text-xs text-muted">{label}</p>
      <p className={cx('text-2xl font-bold tabular-nums', tone === 'emerald' && 'text-emerald-700 dark:text-emerald-300', tone === 'red' && 'text-red-700 dark:text-red-300')}>{numberFormat.format(value)}</p>
    </div>
  );
}

function PerClass({ m, name }: { m: MethodResult; name: (code: string) => string }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[560px] text-sm">
        <thead className="bg-surface-2 text-xs text-muted">
          <tr>{['الفئة', 'العينات', 'Precision', 'Recall', 'F1'].map((h) => <th key={h} className="px-3 py-2 text-start font-medium">{h}</th>)}</tr>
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
            <td className="px-3 py-2">المتوسط (Macro)</td>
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

/** Heat map in one hue (light → dark = share of the row): magnitude, not identity. */
function Confusion({ m, name }: { m: MethodResult; name: (code: string) => string }): ReactNode {
  const { labels, matrix } = m.metrics!;
  const rows = labels.map((l, i) => ({ label: l, cells: matrix[i], total: matrix[i].reduce((a, b) => a + b, 0) })).filter((r) => r.total > 0);
  return (
    <div className="overflow-x-auto">
      <table className="border-separate border-spacing-0.5 text-xs">
        <thead>
          <tr>
            <th className="p-1 text-start text-muted">الصحيح ↓ / المتوقع ←</th>
            {labels.map((l) => <th key={l} className="w-14 p-1 align-bottom font-medium text-ink-2"><span className="block max-w-14 truncate" title={name(l)}>{name(l)}</span></th>)}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.label}>
              <th className="max-w-36 truncate p-1 text-start font-medium text-ink-2" title={name(r.label)}>{name(r.label)}</th>
              {r.cells.map((v, j) => {
                const share = r.total ? v / r.total : 0;
                const diagonal = labels[j] === r.label;
                return (
                  <td key={j} title={`${name(r.label)} ← ${name(labels[j])}: ${v}`}
                    className={cx('h-10 w-14 rounded text-center tabular-nums', diagonal && v > 0 && 'ring-2 ring-brand-700/40 ring-inset')}
                    style={{ background: v ? `color-mix(in srgb, var(--color-brand-700) ${Math.round(12 + share * 78)}%, var(--color-surface))` : 'var(--color-surface-2)', color: share > 0.5 ? '#fff' : 'var(--color-ink)' }}>
                    {v || ''}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
