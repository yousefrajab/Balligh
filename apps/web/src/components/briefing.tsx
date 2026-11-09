import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Lightbulb, RefreshCw, Sparkles, TrendingUp, TriangleAlert } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { Link } from 'react-router';
import { get, post } from '../lib/api';
import { timeAgo } from '../lib/reports';
import { dateFormat, errorText, tr } from '../i18n';
import { Skeleton } from './brand';
import { Alert, Button, Card } from './ui';

type Briefing = {
  id: number; periodStart: string; periodEnd: string; model: string; createdAt: string; createdBy: { name: string } | null;
  content: { headline: string; summary: string; highlights: string[]; risks: string[]; recommendations: { action: string; reason: string }[] };
  facts: { urgent: { reference: string }[] };
};

const WEEK = 7 * 86_400_000;

/**
 * The weekly AI briefing for an organization (`/org/:id/briefing`) or the platform (`/admin/briefing`).
 * Written once a week on first visit (a stale or missing briefing is regenerated), or on demand.
 */
export function BriefingCard({ endpoint, reviewBase = '/app/review' }: { endpoint: string; reviewBase?: string }) {
  const qc = useQueryClient();
  const key = ['briefing', endpoint];
  const q = useQuery({ queryKey: key, queryFn: () => get<{ briefing: Briefing | null }>(endpoint) });
  const make = useMutation({
    mutationFn: () => post<{ briefing: Briefing }>(endpoint),
    onSuccess: (r) => qc.setQueryData(key, r),
  });

  // Once a week it writes itself: no briefing yet, or the last one is older than 7 days.
  const asked = useRef(false);
  const b = q.data?.briefing;
  const stale = q.isSuccess && (!b || Date.now() - new Date(b.createdAt).getTime() > WEEK);
  useEffect(() => {
    if (stale && !asked.current) { asked.current = true; make.mutate(); }
  }, [stale, make]);

  const writing = make.isPending || (stale && !make.isError);
  const isAi = b && !b.model.startsWith('template:');

  return (
    <Card className="relative overflow-hidden border-brand-200 bg-gradient-to-bl from-brand-50/70 to-surface dark:border-brand-900/60 dark:from-brand-900/20">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <span className="flex size-9 items-center justify-center rounded-xl bg-brand-700 text-white dark:bg-brand-600"><Sparkles className="size-5" aria-hidden /></span>
        <div className="min-w-0 flex-1">
          <h2 className="text-lg font-semibold">{tr('الملخص الأسبوعي')}</h2>
          {b && (
            <p className="text-xs text-muted">
              {dateFormat.format(new Date(b.periodStart))} – {dateFormat.format(new Date(b.periodEnd))}{' '}{tr('· كُتب')}{' '}{timeAgo(b.createdAt)}
              {' · '}{isAi ? <>{tr('بالذكاء الاصطناعي (')}<span dir="ltr">{b.model}</span>)</> : tr('تلقائياً من الأرقام')}
            </p>
          )}
        </div>
        {b && (
          <Button size="sm" variant="ghost" onClick={() => make.mutate()} loading={make.isPending} title={tr('كتابة ملخص جديد من أرقام اللحظة')}>
            <RefreshCw className="size-4" />{' '}{tr('تحديث')}
          </Button>
        )}
      </div>

      {make.isError && <div className="mb-3"><Alert tone="error">{errorText(make.error)}</Alert></div>}
      {q.isError && <Alert tone="error">{errorText(q.error)}</Alert>}

      {(q.isLoading || (writing && !b)) && (
        <div className="space-y-2" role="status" aria-label={tr('يُكتب الملخص')}>
          <Skeleton className="h-5 w-2/3" /><Skeleton className="h-3 w-full" /><Skeleton className="h-3 w-5/6" />
          {writing && <p className="pt-1 text-sm text-muted">{tr('يقرأ الذكاء الاصطناعي أرقام الأسبوع ويكتب الملخص…')}</p>}
        </div>
      )}

      {b && (
        <div className={writing ? 'opacity-60 transition-opacity' : undefined}>
          <p className="text-lg font-semibold leading-8 text-ink">{b.content.headline}</p>
          <p className="mt-1 leading-7 text-ink-2">{b.content.summary}</p>

          <div className="mt-4 grid gap-4 md:grid-cols-3">
            <Section Icon={TrendingUp} title={tr('أبرز ما حدث')} items={b.content.highlights} tone="text-brand-700 dark:text-brand-300" />
            <Section Icon={TriangleAlert} title={tr('يحتاج انتباهاً')} items={b.content.risks} tone="text-signal-600 dark:text-signal-500" />
            <div>
              <h3 className="mb-2 flex items-center gap-1.5 text-sm font-semibold text-amber-700 dark:text-amber-300"><Lightbulb className="size-4" aria-hidden />{' '}{tr('المقترح للأسبوع القادم')}</h3>
              {b.content.recommendations.length === 0 ? <p className="text-sm text-muted">{tr('لا شيء.')}</p> : (
                <ol className="space-y-2 text-sm">
                  {b.content.recommendations.map((r, i) => (
                    <li key={i}><span className="font-medium text-ink">{r.action}</span><span className="block text-muted">{r.reason}</span></li>
                  ))}
                </ol>
              )}
            </div>
          </div>

          {b.facts.urgent.length > 0 && (
            <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-line pt-3 text-sm">
              <span className="text-muted">{tr('البلاغات المذكورة:')}</span>
              {b.facts.urgent.map((u) => (
                <Link key={u.reference} to={`${reviewBase}?q=${encodeURIComponent(u.reference)}`} dir="ltr"
                  className="rounded-full bg-surface px-2.5 py-0.5 font-mono text-xs ring-1 ring-line hover:ring-brand-400">{u.reference}</Link>
              ))}
              <Link to={reviewBase} className="ms-auto inline-flex items-center gap-1 font-medium text-brand-700 dark:text-brand-300">{tr('قائمة المراجعة')}{' '}<ArrowLeft className="flip-ltr size-4" aria-hidden /></Link>
            </div>
          )}
          <p className="mt-3 text-xs text-muted">{tr('كل رقم في الملخص محسوب من بيانات المنصة؛ الذكاء الاصطناعي يصوغها فقط. راجع التفاصيل في صفحة التحليلات.')}</p>
        </div>
      )}
    </Card>
  );
}

function Section({ Icon, title, items, tone }: { Icon: typeof Sparkles; title: string; items: string[]; tone: string }) {
  return (
    <div>
      <h3 className={`mb-2 flex items-center gap-1.5 text-sm font-semibold ${tone}`}><Icon className="size-4" aria-hidden /> {title}</h3>
      {items.length === 0 ? <p className="text-sm text-muted">{tr('لا شيء.')}</p> : (
        <ul className="space-y-1.5 text-sm leading-6 text-ink-2">
          {items.map((x, i) => <li key={i} className="flex gap-2"><span aria-hidden className="mt-2.5 size-1.5 shrink-0 rounded-full bg-current opacity-50" />{x}</li>)}
        </ul>
      )}
    </div>
  );
}
