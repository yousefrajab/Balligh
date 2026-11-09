/** Links to the original, merged copies, or pending duplicate candidates. */
import {
  Copy } from 'lucide-react';
import { Link } from 'react-router';
import { Alert } from '../../../components/ui';
import type { ReviewDetails } from '../../../lib/review';
import { numberFormat, tr } from '../../../i18n';

export function DuplicateBanner({ d }: { d: ReviewDetails }) {
  if (!d.duplicateOf && !d.duplicates.length && !d.candidates.length) return null;
  const ref = (id: number, reference: string) => <Link key={id} to={`/app/review/${id}`} className="font-semibold underline" dir="ltr">{reference}</Link>;
  return (
    <div className="mb-6 space-y-2">
      {d.duplicateOf && (
        <Alert tone="info">
          <span className="inline-flex flex-wrap items-center gap-1.5"><Copy className="size-4" />{' '}{tr('هذا البلاغ مُدمج كمكرر للبلاغ')}{' '}{ref(d.duplicateOf.id, d.duplicateOf.reference)}{tr('. لفك الدمج اختر «بدء المراجعة».')}</span>
        </Alert>
      )}
      {d.duplicates.length > 0 && (
        <Alert tone="success">
          <span className="inline-flex flex-wrap items-center gap-1.5">
            <Copy className="size-4" />{' '}{tr('دُمج فيه')}{' '}{numberFormat.format(d.duplicates.length)}{' '}{tr('بلاغ مكرر (تُحسب تأكيدات):')}
            {d.duplicates.map((x, i) => <span key={x.id}>{i > 0 && tr('، ')}{ref(x.id, x.reference)}</span>)}
          </span>
        </Alert>
      )}
      {d.candidates.length > 0 && (
        <Alert tone="info">
          <span className="inline-flex flex-wrap items-center gap-1.5">
            <Copy className="size-4" />{' '}{tr('يُحتمل أن يكون مكرراً مع:')}
            {d.candidates.map((c, i) => <span key={c.id}>{i > 0 && tr('، ')}{ref(c.otherId, c.otherReference)} ({numberFormat.format(Math.round(c.totalScore * 100))}%)</span>)}
            <Link to="/app/review/duplicates" className="ms-2 font-medium text-brand-700 dark:text-brand-300">{tr('احسم من صفحة التكرار')}</Link>
          </span>
        </Alert>
      )}
    </div>
  );
}

// ───────── Status change dialog ─────────
