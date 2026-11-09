/** Step 2 helper: what the AI drafted from the photos, and its follow-up questions. */
import { AlertTriangle, Check, Loader2, Plus, ShieldCheck, WandSparkles } from 'lucide-react';
import { useState } from 'react';
import { CategoryChip, SeverityBadge } from '../../../components/report';
import { Alert } from '../../../components/ui';
import type { Category } from '../../../lib/reports';
import { numberFormat, tr } from '../../../i18n';
import type { Draft } from './types';

// ───────── Step 2: AI draft from the photos ─────────
export const SEVERITY_HINT = { LOW: tr('إزعاج'), MEDIUM: tr('تحتاج متابعة قريبة'), HIGH: tr('خطر على الصحة أو السلامة'), CRITICAL: tr('خطر فوري') } as const;

export function DraftCard({ pending, draft, failed, categories, description, usedDraft, applyDraft, addAnswer }: {
  pending: boolean; draft?: Draft; failed: boolean; categories: Category[]; description: string; usedDraft: string | null;
  applyDraft: (text: string) => void; addAnswer: (text: string) => void;
}) {
  if (pending) {
    return (
      <div className="mb-6 rounded-2xl border border-brand-200 bg-brand-50/60 p-4 dark:border-brand-800 dark:bg-brand-900/20" role="status">
        <p className="flex items-center gap-2 font-semibold text-brand-800 dark:text-brand-200"><Loader2 className="size-5 animate-spin" />{' '}{tr('نحلّل صورتك ونجهّز لك مسودة البلاغ…')}</p>
        <div className="mt-3 space-y-2" aria-hidden>
          <span className="block h-3 w-4/5 animate-pulse rounded bg-brand-100 dark:bg-brand-800/50" />
          <span className="block h-3 w-3/5 animate-pulse rounded bg-brand-100 dark:bg-brand-800/50" />
        </div>
        <p className="mt-3 text-xs text-ink-2">{tr('يمكنك البدء بالكتابة الآن، ولن نستبدل ما تكتبه.')}</p>
      </div>
    );
  }
  if (failed || !draft || !draft.ok) {
    return failed || (draft && !draft.ok)
      ? <div className="mb-6"><Alert tone="info">{tr('تعذّر تحليل الصورة الآن. اكتب الوصف بنفسك، وسيُحلَّل البلاغ بعد إرساله.')}</Alert></div>
      : null;
  }
  const category = categories.find((c) => c.code === draft.categoryCode) ?? null;
  return (
    <div className="mb-6 rounded-2xl border border-brand-200 bg-brand-50/60 p-4 dark:border-brand-800 dark:bg-brand-900/20">
      <p className="flex items-center gap-2 font-semibold text-brand-800 dark:text-brand-200">
        <WandSparkles className="size-5" /> {draft.notAProblem ? tr('لم نتعرّف على مشكلة واضحة في الصورة') : tr('هذا ما رأيناه في صورتك')}
      </p>
      {draft.notAProblem ? (
        <p className="mt-2 text-sm text-ink-2">{tr('تأكد أن الصورة تُظهر المشكلة نفسها بوضوح، أو صِفها بكلماتك في الأسفل.')}</p>
      ) : (
        <>
          <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
            {category && <span className="inline-flex items-center gap-1.5 rounded-full bg-surface px-3 py-1 font-semibold ring-1 ring-line"><CategoryChip category={category} /></span>}
            <span className="text-xs text-muted">{tr('ثقة')}{' '}{numberFormat.format(Math.round(draft.confidence * 100))}%</span>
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
              <button type="button" onClick={() => applyDraft(draft.description)} className="mt-2 text-sm font-semibold text-brand-700 dark:text-brand-300">{tr('استبدل وصفي بهذا الوصف')}</button>
            </div>
          )}
        </>
      )}
      {draft.containsPeople && (
        <p className="mt-3 flex items-start gap-2 text-sm text-amber-800 dark:text-amber-200"><ShieldCheck className="mt-0.5 size-4 shrink-0" />
          {tr('تظهر أشخاص في الصورة. لن تُعرض صورك للعامة، لكن يفضَّل تصوير المشكلة وحدها إن أمكن.')}</p>
      )}
      {draft.questions.length > 0 && !draft.notAProblem && (
        <div className="mt-4 border-t border-brand-200/70 pt-3 dark:border-brand-800">
          <p className="mb-2 text-sm font-medium">{tr('أضف ما لا تُظهره الصورة (اختياري):')}</p>
          <ul className="space-y-2">{draft.questions.map((q) => <Question key={q} question={q} onAnswer={addAnswer} />)}</ul>
        </div>
      )}
      <p className="mt-3 text-[11px] text-muted">{tr('اقتراح آلي من الصورة وحدها؛ راجعه وعدّله. يراجع البلاغَ مختصٌّ قبل اعتماده.')}</p>
    </div>
  );
}

export function Question({ question, onAnswer }: { question: string; onAnswer: (text: string) => void }) {
  const [value, setValue] = useState('');
  const [done, setDone] = useState(false);
  const add = () => { if (!value.trim()) return; onAnswer(value); setDone(true); };
  return (
    <li className="text-sm">
      <label className="mb-1 block text-ink-2">{question}</label>
      {done ? <p className="flex items-center gap-1.5 text-brand-700 dark:text-brand-300"><Check className="size-4" />{' '}{tr('أُضيفت إجابتك إلى الوصف')}</p> : (
        <div className="flex gap-2">
          <input value={value} onChange={(e) => setValue(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); add(); } }}
            className="h-9 min-w-0 flex-1 rounded-lg border border-line bg-surface px-3" placeholder={tr('إجابتك…')} />
          <button type="button" onClick={add} className="inline-flex h-9 items-center gap-1 rounded-lg border border-line bg-surface px-3 font-semibold hover:bg-surface-2"><Plus className="size-4" />{' '}{tr('أضف')}</button>
        </div>
      )}
    </li>
  );
}
