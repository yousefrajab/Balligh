import type { ReportStatus } from '@balligh/shared';
import { useQuery } from '@tanstack/react-query';
import { Check, Copy, Link2, UserPlus } from 'lucide-react';
import { useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router';
import { ListSkeleton } from '../../components/brand';
import { CategoryChip, StatusBadge, Timeline } from '../../components/report';
import { Alert, Button, buttonClass, Card } from '../../components/ui';
import { get } from '../../lib/api';
import type { Category, HistoryEntry, ReportImage, Resolution } from '../../lib/reports';
import { BeforeAfter, FeedbackCard, FeedbackList } from '../../components/resolution';
import { dateTimeFormat, errorText, tr } from '../../i18n';

type Tracked = {
  reference: string; status: ReportStatus; description: string; summary: string | null; category: Category | null;
  area: { name: string } | null; aiStatus: string; closeReason: string | null; createdAt: string; isPubliclyVisible: boolean;
  history: { toStatus: ReportStatus; reason: string | null; createdAt: string }[];
  images: ReportImage[];
} & Resolution;

/**
 * A visitor's private view of the report they sent without an account (research doc 4.4.1): opened with
 * the secret link they received on submission. Shows status, history and the outcome; nothing else.
 */
export function TrackPage() {
  const { reference = '' } = useParams();
  const [params] = useSearchParams();
  const key = params.get('key') ?? '';
  const q = useQuery({
    queryKey: ['track', reference, key],
    queryFn: () => get<{ report: Tracked }>(`/public/track/${reference}?key=${encodeURIComponent(key)}`),
    enabled: !!key,
    refetchInterval: 30_000,
  });
  const r = q.data?.report;
  const history: HistoryEntry[] = (r?.history ?? []).map((h, i, all) => ({
    toStatus: h.toStatus, fromStatus: i ? all[i - 1].toStatus : null, reason: h.reason, createdAt: h.createdAt, by: null,
  })).reverse();

  return (
    <div className="mx-auto max-w-3xl px-4 py-10">
      {params.get('created') && (
        <div className="mb-5">
          <Alert tone="success">{tr('وصل بلاغك برقم')}{' '}<b dir="ltr">{reference}</b>{tr('. شكراً لك! سيصل إلى الجهة المسؤولة عن المنطقة لمراجعته.')}</Alert>
        </div>
      )}
      {!key && <Alert tone="error">{tr('الرابط غير مكتمل. افتح رابط المتابعة كما حصلت عليه بعد إرسال البلاغ.')}</Alert>}
      {q.isLoading && <ListSkeleton count={2} />}
      {q.isError && <Alert tone="error">{errorText(q.error)}</Alert>}

      {r && (
        <>
          <div className="mb-5 flex flex-wrap items-center gap-3">
            <h1 className="text-2xl font-bold">{tr('متابعة البلاغ')}{' '}<span dir="ltr">{r.reference}</span></h1>
            <StatusBadge status={r.status} />
          </div>

          <SaveLinkCard />

          {r.canGiveFeedback && (
            <div className="mt-5">
              <FeedbackCard endpoint={`/public/track/${r.reference}/feedback?key=${encodeURIComponent(key)}`} onDone={() => void q.refetch()} />
            </div>
          )}
          {r.afterImages.length > 0 && <div className="mt-5"><BeforeAfter before={r.images} after={r.afterImages} check={r.resolutionCheck} /></div>}
          {r.feedback.length > 0 && <div className="mt-5"><FeedbackList feedback={r.feedback} /></div>}

          <div className="mt-5 grid gap-5 md:grid-cols-[1fr_1fr]">
            <Card>
              <h2 className="mb-3 text-lg font-semibold">{tr('ما أرسلته')}</h2>
              <div className="mb-2 flex flex-wrap items-center gap-2"><CategoryChip category={r.category} />{r.area && <span className="text-sm text-muted">{r.area.name}</span>}</div>
              <p className="whitespace-pre-line leading-7 text-ink-2">{r.description}</p>
              <p className="mt-3 text-xs text-muted">{tr('أُرسل')}{' '}{dateTimeFormat.format(new Date(r.createdAt))}</p>
              {r.closeReason && <p className="mt-3 rounded-lg bg-surface-2 p-3 text-sm"><b>{tr('النتيجة:')}</b> {r.closeReason}</p>}
              {r.isPubliclyVisible && <Link to={`/reports/${r.reference}`} className="mt-3 inline-block text-sm font-medium text-brand-700 dark:text-brand-300">{tr('صفحته العامة على الخريطة ←')}</Link>}
            </Card>
            <Card>
              <h2 className="mb-4 text-lg font-semibold">{tr('مراحل البلاغ')}</h2>
              <Timeline history={history} />
            </Card>
          </div>

          <Card className="mt-5 flex flex-wrap items-center gap-4">
            <UserPlus className="size-6 text-brand-600" aria-hidden />
            <p className="min-w-60 flex-1 text-sm text-ink-2">{tr('بحساب مجاني تتابع كل بلاغاتك في مكان واحد، وتصلك الإشعارات، وتتحدث مع الجهة المختصة مباشرة.')}</p>
            <Link to="/register" className={buttonClass('secondary', 'sm')}>{tr('أنشئ حساباً')}</Link>
          </Card>
        </>
      )}
    </div>
  );
}

/** The link is the only key to this page: invite the visitor to keep it. */
function SaveLinkCard() {
  const [copied, setCopied] = useState(false);
  return (
    <Card className="flex flex-wrap items-center gap-3 border-amber-300 bg-amber-50/60 dark:border-amber-800/60 dark:bg-amber-950/20">
      <Link2 className="size-5 text-amber-700 dark:text-amber-300" aria-hidden />
      <p className="min-w-60 flex-1 text-sm">{tr('احفظ رابط هذه الصفحة: هو الطريقة الوحيدة لمتابعة بلاغك دون حساب. حُفظ أيضاً على هذا الجهاز.')}</p>
      <Button size="sm" variant="secondary" onClick={async () => {
        try { await navigator.clipboard.writeText(window.location.href.replace(/[?&]created=1/, '')); setCopied(true); } catch { /* no clipboard */ }
      }}>
        {copied ? <><Check className="size-4" />{' '}{tr('نُسخ')}</> : <><Copy className="size-4" />{' '}{tr('نسخ الرابط')}</>}
      </Button>
    </Card>
  );
}
