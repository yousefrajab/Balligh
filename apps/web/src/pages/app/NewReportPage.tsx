import { createReportSchema, LIMITS } from '@balligh/shared';
import { useMutation, useQuery } from '@tanstack/react-query';
import { AlertTriangle, Camera, Check, ChevronLeft, ChevronRight, ImagePlus, Loader2, MapPin, Plus, ScanSearch, ShieldCheck, Trash2, Users, WandSparkles } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { LocationPicker, type PickedLocation } from '../../components/map';
import { CategoryChip, SeverityBadge, StatusBadge } from '../../components/report';
import { Alert, Button, Card, cx, PageHeader, TextArea } from '../../components/ui';
import { api, get, post } from '../../lib/api';
import { compressImage, formatBytes } from '../../lib/images';
import type { Category, NearbyReport, Report } from '../../lib/reports';
import { errorText, numberFormat, t, LOCALE } from '../../i18n';

type Photo = { file: File; preview: string };
type Draft = {
  ok: true; model: string; latencyMs: number; notAProblem: boolean; categoryCode: string | null; confidence: number;
  severity: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL'; description: string; hazards: string[]; containsPeople: boolean; questions: string[];
} | { ok: false };
const STEPS = ['الصور', 'الوصف', 'الموقع', 'المراجعة والإرسال'];

/** New report wizard (SPEC page 18): photos → description → location (+ nearby reports) → review → send. */
export function NewReportPage() {
  const navigate = useNavigate();
  const [step, setStep] = useState(0);
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [description, setDescription] = useState('');
  const [observedAt, setObservedAt] = useState(() => toLocalInput(new Date()));
  const [categoryCode, setCategoryCode] = useState('');
  // Coming from "report a problem here" on the home map: start from that GPS fix (still adjustable in step 3).
  const [params] = useSearchParams();
  const [location, setLocation] = useState<PickedLocation | null>(() => {
    const lat = Number(params.get('lat'));
    const lng = Number(params.get('lng'));
    if (!params.get('lat') || !Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
    const acc = Number(params.get('acc'));
    return { latitude: lat, longitude: lng, ...(acc > 0 ? { accuracy: acc, source: 'gps' as const } : { source: 'manual' as const }) };
  });
  const [stepError, setStepError] = useState<string | null>(null);
  // Image-first: what the AI drafted from the photos, and whether the description started from it.
  const [draftFor, setDraftFor] = useState<string>('');
  const [usedDraft, setUsedDraft] = useState<string | null>(null);
  const draft = useMutation({
    mutationFn: () => {
      const fd = new FormData();
      photos.slice(0, 3).forEach((p) => fd.append('images', p.file));
      return api<Draft>('/reports/draft', { method: 'POST', body: fd });
    },
    onSuccess: (d) => {
      // No problem recognised: show the warning only; the AI's note about the photo is not a report description.
      if (!d.ok || d.notAProblem) return;
      // Fill only what the reporter has not written or chosen yet.
      if (!description.trim()) { setDescription(d.description); setUsedDraft(d.description); }
      if (!categoryCode && d.categoryCode && d.confidence >= 0.5) setCategoryCode(d.categoryCode);
    },
  });

  const categories = useQuery({ queryKey: ['public', 'categories'], queryFn: () => get<{ categories: Category[] }>('/public/categories') });

  useEffect(() => () => photos.forEach((p) => URL.revokeObjectURL(p.preview)), [photos]);

  const submit = useMutation({
    mutationFn: () => {
      const fd = new FormData();
      fd.set('description', description.trim());
      fd.set('latitude', String(location!.latitude));
      fd.set('longitude', String(location!.longitude));
      if (location!.accuracy) fd.set('accuracy', String(Math.round(location!.accuracy)));
      fd.set('observedAt', new Date(observedAt).toISOString());
      if (categoryCode) fd.set('categoryCode', categoryCode);
      fd.set('descriptionOrigin', !usedDraft ? 'USER' : description.trim() === usedDraft.trim() ? 'AI_DRAFT' : 'AI_EDITED');
      photos.forEach((p) => fd.append('images', p.file));
      return api<{ report: Report }>('/reports', { method: 'POST', body: fd });
    },
    onSuccess: ({ report }) => navigate(`/app/reports/${report.id}?created=1`, { replace: true }),
  });

  function next() {
    setStepError(null);
    if (step === 0 && photos.length === 0) return setStepError('أضف صورة واحدة على الأقل.');
    if (step === 0) {
      const key = photos.map((p) => p.preview).join('|');
      if (key !== draftFor) { setDraftFor(key); draft.mutate(); }
    }
    if (step === 1) {
      const check = createReportSchema.shape.description.safeParse(description);
      if (!check.success) return setStepError(t(check.error.issues[0].message));
    }
    if (step === 2 && !location) return setStepError('حدّد موقع المشكلة على الخريطة.');
    setStep((s) => s + 1);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  return (
    <>
      <PageHeader title="بلاغ جديد" subtitle="صوّر المشكلة، صِفها، وحدّد مكانها. يستغرق ذلك دقيقة واحدة." />
      <Stepper current={step} />

      <Card className="mt-6">
        {stepError && <div className="mb-4"><Alert tone="error">{stepError}</Alert></div>}
        {step === 0 && <PhotosStep photos={photos} setPhotos={setPhotos} setError={setStepError} />}
        {step === 1 && (
          <>
            <DraftCard pending={draft.isPending} draft={draft.data} failed={draft.isError} categories={categories.data?.categories ?? []}
              description={description} usedDraft={usedDraft}
              applyDraft={(text) => { setDescription(text); setUsedDraft(text); }}
              addAnswer={(answer) => setDescription((d) => `${d.trim()}${d.trim() ? '\n' : ''}${answer.trim()}`)} />
            <DescriptionStep
              description={description} setDescription={(v) => { setDescription(v); if (!v.trim()) setUsedDraft(null); }}
              observedAt={observedAt} setObservedAt={setObservedAt}
              categoryCode={categoryCode} setCategoryCode={setCategoryCode} categories={categories.data?.categories ?? []}
            />
          </>
        )}
        {step === 2 && <LocationStep location={location} setLocation={setLocation} />}
        {step === 3 && (
          <ReviewStep photos={photos} description={description} observedAt={observedAt} location={location!}
            aiOrigin={!usedDraft ? null : description.trim() === usedDraft.trim() ? 'كما اقترحه الذكاء الاصطناعي' : 'مقترح آلياً وعدّلته'}
            category={categories.data?.categories.find((c) => c.code === categoryCode) ?? null} onEdit={setStep} />
        )}

        {submit.isError && <div className="mt-4"><Alert tone="error">{errorText(submit.error)}</Alert></div>}

        <div className="mt-8 flex items-center justify-between gap-3 border-t border-line pt-5">
          {step > 0 ? (
            <Button variant="secondary" onClick={() => { setStepError(null); setStep((s) => s - 1); }} disabled={submit.isPending}>
              <ChevronRight className="size-4" /> {t('common.back')}
            </Button>
          ) : <span />}
          {step < 3 ? (
            <Button onClick={next}>التالي <ChevronLeft className="size-4" /></Button>
          ) : (
            <Button size="lg" onClick={() => submit.mutate()} loading={submit.isPending}>
              {submit.isPending ? 'جارٍ الإرسال والتحليل…' : 'أرسل البلاغ'}
            </Button>
          )}
        </div>
      </Card>
    </>
  );
}

function Stepper({ current }: { current: number }) {
  return (
    <ol className="grid grid-cols-4 gap-2">
      {STEPS.map((label, i) => (
        <li key={label} className="flex flex-col gap-2">
          <span className={cx('h-1.5 rounded-full', i <= current ? 'bg-brand-500' : 'bg-line')} />
          <span className={cx('flex items-center gap-1.5 text-xs font-medium sm:text-sm', i === current ? 'text-ink' : 'text-muted')}>
            <span className={cx('flex size-5 items-center justify-center rounded-full text-[11px]', i < current ? 'bg-brand-600 text-white' : i === current ? 'bg-brand-100 text-brand-800' : 'bg-surface-2')}>
              {i < current ? <Check className="size-3" /> : numberFormat.format(i + 1)}
            </span>
            <span className="hidden sm:inline">{label}</span>
          </span>
        </li>
      ))}
    </ol>
  );
}

// ───────── Step 1: photos ─────────
function PhotosStep({ photos, setPhotos, setError }: { photos: Photo[]; setPhotos: (p: Photo[]) => void; setError: (e: string | null) => void }) {
  const fileInput = useRef<HTMLInputElement>(null);
  const cameraInput = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);

  async function add(list: FileList | null) {
    if (!list) return;
    setError(null);
    const room = LIMITS.maxImages - photos.length;
    const files = [...list].filter((f) => f.type.startsWith('image/') || /\.(heic|heif)$/i.test(f.name)).slice(0, room);
    if (list.length > room) setError(`يمكنك إضافة ${numberFormat.format(LIMITS.maxImages)} صور كحد أقصى.`);
    setBusy(true);
    const added: Photo[] = [];
    for (const f of files) {
      const file = await compressImage(f);
      if (file.size > LIMITS.maxImageBytes) { setError(t('reports.imageTooLarge')); continue; }
      added.push({ file, preview: URL.createObjectURL(file) });
    }
    setBusy(false);
    setPhotos([...photos, ...added]);
  }

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-lg font-semibold">صور المشكلة</h2>
        <p className="mt-1 text-sm text-ink-2">صورة واضحة للمشكلة نفسها (حتى {numberFormat.format(LIMITS.maxImages)} صور). تجنّب تصوير وجوه الأشخاص.</p>
      </div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {photos.map((p, i) => (
          <figure key={p.preview} className="group relative aspect-square overflow-hidden rounded-xl border border-line">
            <img src={p.preview} alt={`صورة ${i + 1}`} className="size-full object-cover" />
            <figcaption className="absolute inset-x-0 bottom-0 bg-black/50 px-2 py-1 text-xs text-white">{formatBytes(p.file.size)}</figcaption>
            <button type="button" onClick={() => { URL.revokeObjectURL(p.preview); setPhotos(photos.filter((x) => x !== p)); }}
              className="absolute top-2 end-2 flex size-8 items-center justify-center rounded-full bg-black/60 text-white hover:bg-red-600" aria-label="حذف الصورة">
              <Trash2 className="size-4" />
            </button>
          </figure>
        ))}
        {photos.length < LIMITS.maxImages && (
          <>
            <button type="button" onClick={() => cameraInput.current?.click()} disabled={busy}
              className="flex aspect-square flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-brand-300 bg-brand-50/50 text-brand-700 hover:bg-brand-50 dark:border-brand-700 dark:bg-brand-900/20 dark:text-brand-300 sm:hidden">
              <Camera className="size-8" /> <span className="text-sm font-semibold">التقط صورة</span>
            </button>
            <button type="button" onClick={() => fileInput.current?.click()} disabled={busy}
              className="flex aspect-square flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-line text-ink-2 hover:border-brand-300 hover:text-brand-700">
              <ImagePlus className="size-8" /> <span className="text-sm font-semibold">{busy ? 'جارٍ التجهيز…' : 'اختر من الجهاز'}</span>
            </button>
          </>
        )}
      </div>
      <input ref={fileInput} type="file" accept="image/*" multiple hidden onChange={(e) => { add(e.target.files); e.target.value = ''; }} />
      <input ref={cameraInput} type="file" accept="image/*" capture="environment" hidden onChange={(e) => { add(e.target.files); e.target.value = ''; }} />
      <p className="flex items-center gap-2 text-sm text-muted"><ShieldCheck className="size-4 text-brand-600" /> نزيل بيانات الموقع والكاميرا من الصور قبل حفظها.</p>
    </div>
  );
}

// ───────── Step 2: AI draft from the photos ─────────
const SEVERITY_HINT = { LOW: 'إزعاج', MEDIUM: 'تحتاج متابعة قريبة', HIGH: 'خطر على الصحة أو السلامة', CRITICAL: 'خطر فوري' } as const;

function DraftCard({ pending, draft, failed, categories, description, usedDraft, applyDraft, addAnswer }: {
  pending: boolean; draft?: Draft; failed: boolean; categories: Category[]; description: string; usedDraft: string | null;
  applyDraft: (text: string) => void; addAnswer: (text: string) => void;
}) {
  if (pending) {
    return (
      <div className="mb-6 rounded-2xl border border-brand-200 bg-brand-50/60 p-4 dark:border-brand-800 dark:bg-brand-900/20" role="status">
        <p className="flex items-center gap-2 font-semibold text-brand-800 dark:text-brand-200"><Loader2 className="size-5 animate-spin" /> نحلّل صورتك ونجهّز لك مسودة البلاغ…</p>
        <div className="mt-3 space-y-2" aria-hidden>
          <span className="block h-3 w-4/5 animate-pulse rounded bg-brand-100 dark:bg-brand-800/50" />
          <span className="block h-3 w-3/5 animate-pulse rounded bg-brand-100 dark:bg-brand-800/50" />
        </div>
        <p className="mt-3 text-xs text-ink-2">يمكنك البدء بالكتابة الآن، ولن نستبدل ما تكتبه.</p>
      </div>
    );
  }
  if (failed || !draft || !draft.ok) {
    return failed || (draft && !draft.ok)
      ? <div className="mb-6"><Alert tone="info">تعذّر تحليل الصورة الآن. اكتب الوصف بنفسك، وسيُحلَّل البلاغ بعد إرساله.</Alert></div>
      : null;
  }
  const category = categories.find((c) => c.code === draft.categoryCode) ?? null;
  return (
    <div className="mb-6 rounded-2xl border border-brand-200 bg-brand-50/60 p-4 dark:border-brand-800 dark:bg-brand-900/20">
      <p className="flex items-center gap-2 font-semibold text-brand-800 dark:text-brand-200">
        <WandSparkles className="size-5" /> {draft.notAProblem ? 'لم نتعرّف على مشكلة واضحة في الصورة' : 'هذا ما رأيناه في صورتك'}
      </p>
      {draft.notAProblem ? (
        <p className="mt-2 text-sm text-ink-2">تأكد أن الصورة تُظهر المشكلة نفسها بوضوح، أو صِفها بكلماتك في الأسفل.</p>
      ) : (
        <>
          <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
            {category && <span className="inline-flex items-center gap-1.5 rounded-full bg-surface px-3 py-1 font-semibold ring-1 ring-line"><CategoryChip category={category} /></span>}
            <span className="text-xs text-muted">ثقة {numberFormat.format(Math.round(draft.confidence * 100))}%</span>
            <SeverityBadge severity={draft.severity} />
            <span className="text-xs text-muted">{SEVERITY_HINT[draft.severity]}</span>
          </div>
          {draft.hazards.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {draft.hazards.map((h) => <span key={h} className="inline-flex items-center gap-1 rounded-full bg-red-50 px-2 py-0.5 text-xs text-red-700 dark:bg-red-950/40 dark:text-red-300"><AlertTriangle className="size-3" /> {h}</span>)}
            </div>
          )}
          {usedDraft === null && description.trim() && (
            <div className="mt-3 rounded-xl bg-surface p-3 text-sm ring-1 ring-line">
              <p className="text-ink-2">{draft.description}</p>
              <button type="button" onClick={() => applyDraft(draft.description)} className="mt-2 text-sm font-semibold text-brand-700 dark:text-brand-300">استبدل وصفي بهذا الوصف</button>
            </div>
          )}
        </>
      )}
      {draft.containsPeople && (
        <p className="mt-3 flex items-start gap-2 text-sm text-amber-800 dark:text-amber-200"><ShieldCheck className="mt-0.5 size-4 shrink-0" />
          تظهر أشخاص في الصورة. لن تُعرض صورك للعامة، لكن يفضَّل تصوير المشكلة وحدها إن أمكن.</p>
      )}
      {draft.questions.length > 0 && !draft.notAProblem && (
        <div className="mt-4 border-t border-brand-200/70 pt-3 dark:border-brand-800">
          <p className="mb-2 text-sm font-medium">أضف ما لا تُظهره الصورة (اختياري):</p>
          <ul className="space-y-2">{draft.questions.map((q) => <Question key={q} question={q} onAnswer={addAnswer} />)}</ul>
        </div>
      )}
      <p className="mt-3 text-[11px] text-muted">اقتراح آلي من الصورة وحدها؛ راجعه وعدّله. يراجع البلاغَ مختصٌّ قبل اعتماده.</p>
    </div>
  );
}

function Question({ question, onAnswer }: { question: string; onAnswer: (text: string) => void }) {
  const [value, setValue] = useState('');
  const [done, setDone] = useState(false);
  const add = () => { if (!value.trim()) return; onAnswer(value); setDone(true); };
  return (
    <li className="text-sm">
      <label className="mb-1 block text-ink-2">{question}</label>
      {done ? <p className="flex items-center gap-1.5 text-brand-700 dark:text-brand-300"><Check className="size-4" /> أُضيفت إجابتك إلى الوصف</p> : (
        <div className="flex gap-2">
          <input value={value} onChange={(e) => setValue(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); add(); } }}
            className="h-9 min-w-0 flex-1 rounded-lg border border-line bg-surface px-3" placeholder="إجابتك…" />
          <button type="button" onClick={add} className="inline-flex h-9 items-center gap-1 rounded-lg border border-line bg-surface px-3 font-semibold hover:bg-surface-2"><Plus className="size-4" /> أضف</button>
        </div>
      )}
    </li>
  );
}

// ───────── Step 2: description ─────────
function DescriptionStep(props: {
  description: string; setDescription: (v: string) => void; observedAt: string; setObservedAt: (v: string) => void;
  categoryCode: string; setCategoryCode: (v: string) => void; categories: Category[];
}) {
  const len = props.description.trim().length;
  return (
    <div className="space-y-6">
      <div>
        <TextArea label="صِف المشكلة" rows={5} value={props.description} onChange={(e) => props.setDescription(e.target.value)}
          placeholder="مثال: أكياس نفايات متراكمة بجانب الخيام عند المدخل الشمالي للمخيم منذ أسبوع، والأطفال يلعبون حولها."
          hint="ماذا ترى؟ منذ متى؟ هل هناك خطر على أحد؟ لا تكتب أسماء أشخاص أو أرقام هواتف." maxLength={LIMITS.descriptionMax} />
        <p className={cx('mt-1 text-end text-xs', len < LIMITS.descriptionMin ? 'text-amber-600' : 'text-muted')}>
          {numberFormat.format(len)} / {numberFormat.format(LIMITS.descriptionMax)}
        </p>
      </div>
      <div className="grid gap-6 sm:grid-cols-2">
        <div className="space-y-1.5">
          <label htmlFor="observedAt" className="block text-sm font-medium text-ink-2">متى لاحظت المشكلة؟</label>
          <input id="observedAt" type="datetime-local" value={props.observedAt} max={toLocalInput(new Date())}
            onChange={(e) => props.setObservedAt(e.target.value)}
            className="h-11 w-full rounded-xl border border-line bg-surface px-3.5 text-ink focus:border-brand-500 focus:outline-none" />
        </div>
      </div>
      <fieldset>
        <legend className="mb-2 text-sm font-medium text-ink-2">نوع المشكلة <span className="text-muted">({t('common.optional')})</span></legend>
        <div className="flex flex-wrap gap-2">
          <ChoiceChip active={props.categoryCode === ''} onClick={() => props.setCategoryCode('')}>
            <ScanSearch className="size-4" /> لست متأكداً، صنّفه تلقائياً
          </ChoiceChip>
          {props.categories.map((c) => (
            <ChoiceChip key={c.code} active={props.categoryCode === c.code} onClick={() => props.setCategoryCode(c.code)}>
              <span className="size-2.5 rounded-full" style={{ background: c.color }} /> {c.nameAr}
            </ChoiceChip>
          ))}
        </div>
      </fieldset>
    </div>
  );
}

function ChoiceChip({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" onClick={onClick} aria-pressed={active}
      className={cx('inline-flex items-center gap-2 rounded-full border px-4 py-2 text-sm font-medium transition',
        active ? 'border-brand-500 bg-brand-50 text-brand-800 dark:bg-brand-900/40 dark:text-brand-200' : 'border-line bg-surface text-ink-2 hover:border-brand-300')}>
      {children}
    </button>
  );
}

// ───────── Step 3: location + nearby reports ─────────
function LocationStep({ location, setLocation }: { location: PickedLocation | null; setLocation: (v: PickedLocation) => void }) {
  const navigate = useNavigate();
  const nearby = useQuery({
    queryKey: ['reports', 'nearby', location?.latitude.toFixed(4), location?.longitude.toFixed(4)],
    queryFn: () => get<{ reports: NearbyReport[] }>(`/reports/nearby?lat=${location!.latitude}&lng=${location!.longitude}`),
    enabled: !!location,
  });
  const confirm = useMutation({
    mutationFn: (id: number) => post(`/reports/${id}/confirm`),
    onSuccess: (_d, id) => navigate(`/app/reports/${id}?confirmed=1`),
  });
  const others = nearby.data?.reports.filter((r) => !r.mine) ?? [];

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-lg font-semibold">أين المشكلة؟</h2>
        <p className="mt-1 text-sm text-ink-2">الموقع الدقيق يراه المراجعون فقط. للعامة نعرض موقعاً تقريبياً (نحو 100 متر).</p>
      </div>
      <LocationPicker value={location} onChange={setLocation} />

      {others.length > 0 && (
        <div className="rounded-card border border-amber-300 bg-amber-50 p-4 dark:border-amber-800 dark:bg-amber-950/30">
          <h3 className="flex items-center gap-2 font-semibold text-amber-900 dark:text-amber-200">
            <Users className="size-5" /> هل هي إحدى هذه المشكلات القريبة؟
          </h3>
          <p className="mt-1 text-sm text-amber-900/80 dark:text-amber-200/80">
            إن كانت كذلك، أكّدها بدل إرسال بلاغ جديد؛ هذا يرفع أولويتها ويمنع التكرار.
          </p>
          <ul className="mt-3 space-y-2">
            {others.map((r) => (
              <li key={r.id} className="flex items-center gap-3 rounded-xl bg-surface p-3">
                {r.thumbUrl ? <img src={r.thumbUrl} alt="" className="size-14 shrink-0 rounded-lg object-cover" /> : <MapPin className="size-6 text-muted" />}
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2"><CategoryChip category={r.category} /><StatusBadge status={r.status} /></div>
                  <p className="truncate text-sm text-ink-2">{r.summary}</p>
                  <p className="text-xs text-muted">على بعد {numberFormat.format(r.distanceMeters)} م · {numberFormat.format(r.confirmationsCount)} تأكيد</p>
                </div>
                <Button size="sm" variant="secondary" loading={confirm.isPending && confirm.variables === r.id} onClick={() => confirm.mutate(r.id)}>
                  نفس المشكلة
                </Button>
              </li>
            ))}
          </ul>
          {confirm.isError && <p className="mt-2 text-sm text-red-600">{errorText(confirm.error)}</p>}
        </div>
      )}
    </div>
  );
}

// ───────── Step 4: review ─────────
function ReviewRow({ label, step, children, onEdit }: { label: string; step: number; children: React.ReactNode; onEdit: (step: number) => void }) {
  return (
    <div className="flex flex-col gap-2 border-b border-line py-4 last:border-0 sm:flex-row sm:items-start">
      <div className="w-40 shrink-0 text-sm font-medium text-muted">{label}</div>
      <div className="min-w-0 flex-1">{children}</div>
      <button type="button" onClick={() => onEdit(step)} className="text-sm font-medium text-brand-700 dark:text-brand-300">تعديل</button>
    </div>
  );
}

function ReviewStep({ photos, description, observedAt, location, category, onEdit, aiOrigin }: {
  photos: Photo[]; description: string; observedAt: string; location: PickedLocation; category: Category | null; onEdit: (step: number) => void; aiOrigin: string | null;
}) {
  return (
    <div>
      <h2 className="text-lg font-semibold">راجع بلاغك قبل الإرسال</h2>
      <div className="mt-3">
        <ReviewRow onEdit={onEdit} label="الصور" step={0}>
          <div className="flex gap-2">{photos.map((p) => <img key={p.preview} src={p.preview} alt="" className="size-16 rounded-lg object-cover" />)}</div>
        </ReviewRow>
        <ReviewRow onEdit={onEdit} label="الوصف" step={1}>
          <p className="whitespace-pre-line text-ink-2">{description}</p>
          {aiOrigin && <p className="mt-1 inline-flex items-center gap-1 text-xs text-muted"><WandSparkles className="size-3.5" /> {aiOrigin}</p>}
        </ReviewRow>
        <ReviewRow onEdit={onEdit} label="نوع المشكلة" step={1}>
          {category ? <CategoryChip category={category} /> : <span className="inline-flex items-center gap-1.5 text-ink-2"><ScanSearch className="size-4 text-brand-600" /> يُصنَّف تلقائياً</span>}
        </ReviewRow>
        <ReviewRow onEdit={onEdit} label="الوقت" step={1}><span className="text-ink-2">{new Date(observedAt).toLocaleString(LOCALE)}</span></ReviewRow>
        <ReviewRow onEdit={onEdit} label="الموقع" step={2}><span className="text-ink-2" dir="ltr">{location.latitude.toFixed(6)}, {location.longitude.toFixed(6)}</span></ReviewRow>
      </div>
      <Alert tone="info">
        بعد الإرسال يحلل Gemini الصور والوصف ويقترح التصنيف ودرجة الخطورة. يمكنك مراجعة الاقتراح وتصحيحه في صفحة البلاغ.{' '}
        <Link to="/privacy" className="underline">كيف نحمي بياناتك؟</Link>
      </Alert>
    </div>
  );
}

function toLocalInput(d: Date) {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}
