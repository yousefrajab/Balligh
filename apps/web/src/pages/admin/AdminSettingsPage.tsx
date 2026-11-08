import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bot, Copy, Gauge, RotateCcw, ShieldCheck } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { Alert, Button, Card, PageHeader, Spinner } from '../../components/ui';
import { get, put } from '../../lib/api';
import { errorText, numberFormat } from '../../i18n';

type Settings = {
  'duplicates.radiusMeters': number; 'duplicates.windowDays': number; 'duplicates.threshold': number;
  'duplicates.weights': { distance: number; time: number; category: number; text: number; image: number };
  'priority.weights': { severity: number; category: number; confirmations: number; recency: number; location: number };
  'priority.recencyDays': number; 'privacy.publicRoundingMeters': number; 'reports.maxPerHour': number; 'reports.allowGuests': boolean; 'ai.minConfidence': number; 'experiments.requestsPerMinute': number;
};
type Response = { settings: Settings; defaults: Settings; environment: { aiMode: 'live' | 'mock'; geminiModel: string } };

const DUP_LABELS = { distance: 'المسافة', time: 'الزمن', category: 'الفئة', text: 'النص', image: 'الصورة' } as const;
const PRI_LABELS = { severity: 'الخطورة', category: 'وزن الفئة', confirmations: 'التأكيدات', recency: 'الحداثة', location: 'حساسية الموقع' } as const;

/** SPEC page 39: the tunable numbers behind duplicates, priority, privacy and the AI. */
export function AdminSettingsPage() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['admin', 'settings'], queryFn: () => get<Response>('/admin/settings') });
  // Unsaved edits; until the first edit the form shows the saved settings (no copy-into-state effect).
  const [edits, setEdits] = useState<Settings | null>(null);
  const form = edits ?? q.data?.settings ?? null;
  const setForm = setEdits;
  const [notice, setNotice] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: () => put<{ changed: string[]; reportsRecomputed: number; settings: Settings }>('/admin/settings', form),
    onSuccess: (r) => {
      setForm(r.settings);
      setNotice(r.changed.length ? `حُفظ ${numberFormat.format(r.changed.length)} إعداد.${r.reportsRecomputed ? ` أُعيد حساب أولوية ${numberFormat.format(r.reportsRecomputed)} بلاغ مفتوح.` : ''}` : 'لا تغييرات.');
      qc.invalidateQueries({ queryKey: ['admin', 'settings'] });
    },
  });

  if (q.isLoading || !form) return q.isError ? <Alert tone="error">{errorText(q.error)}</Alert> : <Spinner />;
  const env = q.data!.environment;
  const set = <K extends keyof Settings>(k: K, v: Settings[K]) => { setNotice(null); setForm({ ...form, [k]: v }); };
  const dupSum = Object.values(form['duplicates.weights']).reduce((a, b) => a + b, 0) || 1;
  const priSum = Object.values(form['priority.weights']).reduce((a, b) => a + b, 0) || 1;

  return (
    <>
      <PageHeader title="الإعدادات" subtitle="تُطبَّق فوراً على البلاغات الجديدة، وتُسجَّل كل تغييرات في سجل العمليات."
        actions={<>
          <Button variant="ghost" onClick={() => { setForm(q.data!.defaults); setNotice(null); }}><RotateCcw className="size-4" /> القيم الافتراضية</Button>
          <Button loading={save.isPending} onClick={() => save.mutate()}>حفظ الإعدادات</Button>
        </>} />
      {notice && <div className="mb-4"><Alert tone="success">{notice}</Alert></div>}
      {save.isError && <div className="mb-4"><Alert tone="error">{errorText(save.error)}</Alert></div>}

      <div className="grid gap-6 lg:grid-cols-2">
        <Section Icon={Copy} title="اكتشاف التكرار" text="متى يُعرض بلاغان على المراجع كاحتمال تكرار.">
          <NumberRow label="نصف قطر البحث" unit="م" min={20} max={1000} step={10} value={form['duplicates.radiusMeters']} onChange={(v) => set('duplicates.radiusMeters', v)} />
          <NumberRow label="نافذة الزمن" unit="يوم" min={1} max={90} value={form['duplicates.windowDays']} onChange={(v) => set('duplicates.windowDays', v)} />
          <Slider label="عتبة التشابه" min={0.3} max={0.99} step={0.01} value={form['duplicates.threshold']} format={(v) => `${Math.round(v * 100)}%`} onChange={(v) => set('duplicates.threshold', v)} />
          <p className="pt-2 text-sm font-medium">أوزان عناصر التشابه</p>
          {(Object.keys(DUP_LABELS) as (keyof typeof DUP_LABELS)[]).map((k) => (
            <Slider key={k} label={DUP_LABELS[k]} min={0} max={1} step={0.05} value={form['duplicates.weights'][k]}
              format={(v) => `${Math.round((v / dupSum) * 100)}%`} onChange={(v) => set('duplicates.weights', { ...form['duplicates.weights'], [k]: v })} />
          ))}
        </Section>

        <Section Icon={Gauge} title="أولوية المتابعة" text="الأوزان نسبية: تُعرض حصة كل عنصر من الدرجة الكلية.">
          {(Object.keys(PRI_LABELS) as (keyof typeof PRI_LABELS)[]).map((k) => (
            <Slider key={k} label={PRI_LABELS[k]} min={0} max={100} step={5} value={form['priority.weights'][k]}
              format={(v) => `${Math.round((v / priSum) * 100)}%`} onChange={(v) => set('priority.weights', { ...form['priority.weights'], [k]: v })} />
          ))}
          <NumberRow label="تتلاشى الحداثة خلال" unit="يوم" min={1} max={365} value={form['priority.recencyDays']} onChange={(v) => set('priority.recencyDays', v)} />
        </Section>

        <Section Icon={ShieldCheck} title="الخصوصية والحماية">
          <NumberRow label="تقريب الموقع العام" unit="م" min={50} max={1000} step={10} value={form['privacy.publicRoundingMeters']} onChange={(v) => set('privacy.publicRoundingMeters', v)} />
          <NumberRow label="حد البلاغات لكل مستخدم في الساعة" min={1} max={100} value={form['reports.maxPerHour']} onChange={(v) => set('reports.maxPerHour', v)} />
          <div className="flex items-start gap-3 rounded-xl bg-surface-2 p-3 text-sm">
            <input id="allow-guests" type="checkbox" className="mt-0.5 size-4 accent-brand-600" checked={form['reports.allowGuests']} onChange={(e) => set('reports.allowGuests', e.target.checked)}
              aria-describedby="allow-guests-hint" />
            <div>
              <label htmlFor="allow-guests" className="font-medium">السماح بالإبلاغ دون حساب</label>
              <p id="allow-guests-hint" className="text-muted">يرسل الزائر بلاغه ويتابعه برابط خاص. محدود بخمسة بلاغات في الساعة لكل شبكة.</p>
            </div>
          </div>
        </Section>

        <Section Icon={Bot} title="الذكاء الاصطناعي">
          <Slider label="أدنى ثقة لاعتماد اقتراح الفئة تلقائياً" min={0} max={1} step={0.05} value={form['ai.minConfidence']} format={(v) => `${Math.round(v * 100)}%`} onChange={(v) => set('ai.minConfidence', v)} />
          <div className="rounded-xl bg-surface-2 p-3 text-sm">
            <p>الوضع: <b>{env.aiMode === 'live' ? 'Gemini مفعّل' : 'تجريبي (دون اتصال)'}</b></p>
            <p>النموذج: <b dir="ltr">{env.geminiModel}</b></p>
            <p className="mt-1 text-xs text-muted">يُضبطان من ملف إعدادات الخادم (.env) لأن المفتاح سري ولا يُخزَّن في قاعدة البيانات.</p>
          </div>
          <NumberRow label="طلبات التجربة البحثية في الدقيقة" min={1} max={1000} value={form['experiments.requestsPerMinute']} onChange={(v) => set('experiments.requestsPerMinute', v)} />
          <p className="text-xs text-muted">الحصة المجانية لـ Gemini 5 طلبات في الدقيقة. ارفعها إن كان المفتاح مدفوعاً.</p>
        </Section>
      </div>
    </>
  );
}

function Section({ Icon, title, text, children }: { Icon: typeof Bot; title: string; text?: string; children: ReactNode }) {
  return (
    <Card>
      <h2 className="flex items-center gap-2 text-lg font-semibold"><Icon className="size-5 text-brand-600" /> {title}</h2>
      {text && <p className="mt-1 text-sm text-muted">{text}</p>}
      <div className="mt-4 space-y-3">{children}</div>
    </Card>
  );
}

function NumberRow({ label, unit, value, onChange, min, max, step = 1 }: { label: string; unit?: string; value: number; onChange: (v: number) => void; min: number; max: number; step?: number }) {
  return (
    <label className="flex items-center justify-between gap-3 text-sm">
      <span className="text-ink-2">{label}</span>
      <span className="flex items-center gap-2">
        <input type="number" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))}
          className="h-9 w-24 rounded-lg border border-line bg-surface px-2 text-center tabular-nums" />
        {unit && <span className="w-8 text-muted">{unit}</span>}
      </span>
    </label>
  );
}

function Slider({ label, value, onChange, min, max, step, format }: { label: string; value: number; onChange: (v: number) => void; min: number; max: number; step: number; format: (v: number) => string }) {
  return (
    <label className="block text-sm">
      <span className="flex justify-between"><span className="text-ink-2">{label}</span><b className="tabular-nums">{format(value)}</b></span>
      <input type="range" aria-label={label} min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} className="w-full accent-brand-600" />
    </label>
  );
}
