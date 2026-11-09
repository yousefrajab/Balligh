/** What Gemini suggested, with its confidence and warnings. */
import { useQuery } from '@tanstack/react-query';
import {
  AlertTriangle, CheckCircle2, ScanSearch, UserCheck } from 'lucide-react';
import type { ReactNode } from 'react';
import { CategoryChip } from '../../../components/report';
import { Alert, Card } from '../../../components/ui';
import { get } from '../../../lib/api';
import type { Category } from '../../../lib/reports';
import type { ReviewDetails } from '../../../lib/review';
import { numberFormat, t, tr } from '../../../i18n';

const REVIEW_REASON: Record<string, string> = {
  lowConfidence: tr('ثقة النموذج أقل من الحد المحدد'),
  notAProblem: tr('لم يرَ النموذج مشكلة واضحة'),
  imageTextMismatch: tr('الصورة لا تطابق الوصف'),
  containsPeople: tr('في الصورة أشخاص'),
  highSeverity: tr('خطورة عالية مقترحة'),
  differsFromReporter: tr('يخالف الفئة التي اختارها المُبلّغ'),
  failed: tr('فشل التحليل'),
};

export function AiCard({ d }: { d: ReviewDetails }) {
  const a = d.analyses[0];
  const categories = useQuery({ queryKey: ['public', 'categories'], queryFn: () => get<{ categories: Category[] }>('/public/categories') });
  const suggested = categories.data?.categories.find((c) => c.code === a?.categoryCode);
  return (
    <Card className="border-brand-200 dark:border-brand-800">
      <h2 className="mb-3 flex items-center gap-2 text-lg font-semibold"><ScanSearch className="size-5 text-brand-600" />{' '}{tr('التصنيف المقترح (Gemini)')}</h2>
      {!a && <p className="text-sm text-muted">{d.report.aiStatus === 'PENDING' ? tr('التحليل جارٍ…') : tr('لا يوجد تحليل.')}</p>}
      {a?.status === 'FAILED' && <Alert tone="error">{tr('فشل التحليل الآلي:')}{' '}{a.error ?? tr('خطأ غير معروف')}{tr('. صنّف البلاغ يدوياً.')}</Alert>}
      {a?.status === 'DONE' && (
        <dl className="space-y-3 text-sm">
          {a.needsHumanReview ? (
            <div className="rounded-lg border border-amber-300 bg-amber-50 p-2.5 text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
              <p className="flex items-center gap-1.5 font-semibold"><UserCheck className="size-4" />{' '}{tr('يحتاج مراجعة بشرية')}</p>
              {!!a.reviewReasons?.length && <p className="mt-1 text-xs">{a.reviewReasons.map((r) => REVIEW_REASON[r] ?? r).join(' · ')}</p>}
            </div>
          ) : (
            <p className="flex items-center gap-1.5 rounded-lg bg-emerald-50 p-2 text-xs text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200">
              <CheckCircle2 className="size-4" />{' '}{tr('اقتراح واضح بثقة كافية. يبقى اقتراحاً: القرار للمراجع.')}
            </p>
          )}
          <Row label={tr('الفئة المقترحة')}>{a.categoryCode === 'NOT_A_PROBLEM' ? <span className="text-amber-700">{tr('لا تظهر مشكلة واضحة')}</span> : suggested ? <CategoryChip category={suggested} /> : a.categoryCode}</Row>
          {a.confidence !== null && <Row label={tr('الثقة')}>{numberFormat.format(Math.round(a.confidence * 100))}%</Row>}
          {a.severity && <Row label={tr('الخطورة المقترحة')}>{t(`severity.${a.severity}`)}</Row>}
          {a.summary && <div><dt className="text-muted">{tr('الملخص')}</dt><dd className="mt-1 leading-6">{a.summary}</dd></div>}
          {a.hazards && a.hazards.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {a.hazards.map((h) => <span key={h} className="inline-flex items-center gap-1 rounded-full bg-red-50 px-2 py-0.5 text-xs text-red-700 dark:bg-red-950/40 dark:text-red-300"><AlertTriangle className="size-3" /> {h}</span>)}
            </div>
          )}
          {a.imageTextConsistent === false && <p className="rounded-lg bg-amber-50 p-2 text-amber-800 dark:bg-amber-950/40 dark:text-amber-200">{tr('الصورة لا تطابق الوصف بحسب النموذج. تحقق قبل التوثيق.')}</p>}
          {a.containsPeople && <p className="rounded-lg bg-surface-2 p-2 text-ink-2">{tr('في الصورة أشخاص: لن تظهر الصور للعامة حتى بعد النشر.')}</p>}
          <p className="border-t border-line pt-2 text-xs text-muted">
            {a.model.replace('mock:', tr('وضع تجريبي · '))}{a.latencyMs ? tr(' · {0} ث', numberFormat.format(Math.round(a.latencyMs / 100) / 10)) : ''}
            {d.analyses.length > 1 && tr(' · {0} تحليلات', numberFormat.format(d.analyses.length))}
          </p>
        </dl>
      )}
    </Card>
  );
}

export function Row({ label, children }: { label: string; children: ReactNode }) {
  return <div className="flex justify-between gap-3"><dt className="text-muted">{label}</dt><dd className="font-medium">{children}</dd></div>;
}

// ───────── Author ─────────
