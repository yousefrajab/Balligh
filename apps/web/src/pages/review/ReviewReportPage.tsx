import type { ReportStatus } from '@balligh/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowRight, Ban, CheckCircle2, Eye, EyeOff, Lock, PlayCircle, RotateCcw, type LucideIcon, Wrench } from 'lucide-react';
import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { ProgressSteps, PriorityBadge, SeverityBadge, StatusBadge, Timeline } from '../../components/report';
import { Alert, Button, Card, cx, Spinner } from '../../components/ui';
import { get } from '../../lib/api';
import { timeAgo } from '../../lib/reports';
import type { ReviewDetails } from '../../lib/review';
import { dateTimeFormat, errorText, t, tr, categoryName } from '../../i18n';
import { ChatPanel } from '../../components/chat';
import { DeleteReportButton } from '../../components/deleteReport';
import { useSession } from '../../auth/session';
import { Gallery } from '../app/ReportDetailsPage';
import { ACTION_VARIANT, StatusDialog } from './report/StatusDialog';
import { DuplicateBanner } from './report/DuplicateBanner';
import { LocationCard } from './report/LocationCard';
import { NotesCard } from './report/NotesCard';
import { ClassificationCard } from './report/ClassificationCard';
import { PriorityCard } from './report/PriorityCard';
import { AiCard } from './report/AiCard';
import { AuthorCard } from './report/AuthorCard';
import { AfterPhotosCard } from './report/AfterPhotosCard';

const ACTION_ICON: Record<ReportStatus, LucideIcon> = {
  UNDER_REVIEW: PlayCircle, VERIFIED: CheckCircle2, IN_PROGRESS: Wrench, REJECTED: Ban, CLOSED: Lock, NEW: RotateCcw, DUPLICATE: RotateCcw,
};
/**
 * SPEC page 26: everything a reviewer needs to decide on one report — photos, exact location with nearby
 * reports, the AI suggestion, the author's contact, internal notes — and the actions allowed from its status.
 */
export function ReviewReportPage() {
  const { id } = useParams();
  const { isAdmin } = useSession();
  const qc = useQueryClient();
  const [action, setAction] = useState<ReportStatus | null>(null);
  const q = useQuery({
    queryKey: ['review', 'report', id],
    queryFn: () => get<ReviewDetails>(`/review/reports/${id}`),
    // "After" photos are compared in the background: look again every few seconds until the result is in.
    refetchInterval: (query) => {
      const r = query.state.data?.report;
      return r && r.afterImages.length > 0 && !r.resolutionCheck ? 5000 : false;
    },
  });
  const refresh = () => qc.invalidateQueries({ queryKey: ['review'] });

  if (q.isLoading) return <Spinner />;
  if (q.isError) return <Alert tone="error">{errorText(q.error)}</Alert>;
  const d = q.data!;
  const { report } = d;

  return (
    <>
      <Link to="/app/review" className="mb-4 inline-flex items-center gap-1 text-sm font-medium text-ink-2 hover:text-ink">
        <ArrowRight className="flip-ltr size-4" />{' '}{tr('قائمة المراجعة')}
      </Link>

      <div className="mb-5 flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge status={report.status} />
            {report.severity && <SeverityBadge severity={report.severity} />}
            <PriorityBadge level={report.priorityLevel} score={report.priorityScore} />
            <span className={cx('inline-flex items-center gap-1 text-xs font-medium', report.isPubliclyVisible ? 'text-emerald-700 dark:text-emerald-300' : 'text-muted')}>
              {report.isPubliclyVisible ? <><Eye className="size-3.5" />{' '}{tr('منشور على الخريطة')}</> : <><EyeOff className="size-3.5" />{' '}{tr('غير منشور')}</>}
            </span>
          </div>
          <h1 className="mt-3 text-2xl font-bold sm:text-3xl">{categoryName(report.category) ?? tr('بلاغ بانتظار التصنيف')}</h1>
          <p className="mt-1 text-sm text-muted"><span dir="ltr">{report.reference}</span> · {dateTimeFormat.format(new Date(report.createdAt))} ({timeAgo(report.createdAt)})</p>
        </div>
        {isAdmin && <DeleteReportButton reportId={report.id} reference={report.reference} asAdmin after="/app/admin/reports" />}
      </div>

      {!d.canAct && (
        <div className="mb-6 flex items-start gap-3 rounded-card border border-sky-200 bg-sky-50 p-4 text-sky-900 dark:border-sky-900/60 dark:bg-sky-950/30 dark:text-sky-100" role="status">
          <Eye className="mt-0.5 size-5 shrink-0" aria-hidden />
          <div className="text-sm">
            <p className="font-semibold">{tr('وضع الإشراف: للاطلاع فقط')}</p>
            <p className="mt-0.5">{tr('مدير النظام يتابع كل البلاغات، أما التوثيق والمعالجة والرد على المُبلّغ فهي مهمة فريق الجهة المسؤولة عن المنطقة.')}</p>
          </div>
        </div>
      )}
      {/* Actions allowed from the current status */}
      <Card className="mb-4 px-3 py-4 sm:px-6"><ProgressSteps status={report.status} /></Card>
      {report.status === 'CLOSED' && (
        <div className="mb-6 flex items-start gap-3 rounded-card border border-emerald-200 bg-emerald-50 p-4 text-emerald-900 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-100" role="status">
          <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-emerald-600" aria-hidden />
          <div className="text-sm">
            <p className="font-semibold">{tr('اكتملت الحلقة: المشكلة محلولة والبلاغ مغلق نهائياً.')}</p>
            <p className="mt-0.5">{report.closeReason ? `${tr('السبب المسجّل:')} ${report.closeReason}. ` : ''}{tr('لا يُعاد فتحه إلا إذا قال صاحبه خلال 30 يوماً إن المشكلة لم تُحل، وعندها يصلكم إشعار.')}</p>
          </div>
        </div>
      )}
      {d.canAct && d.allowedTransitions.length > 0 && <Card className="mb-6 flex flex-wrap items-center gap-3 p-4">
        <span className="text-sm font-medium text-ink-2">{tr('الإجراء:')}</span>
        {d.allowedTransitions.map((s) => {
          const Icon = ACTION_ICON[s];
          return (
            <Button key={s} size="sm" variant={ACTION_VARIANT[s] ?? 'secondary'} onClick={() => setAction(s)}>
              <Icon className="size-4" /> {t(`review.action.${s}`)}
            </Button>
          );
        })}
      </Card>}
      <DuplicateBanner d={d} />
      {action && <StatusDialog reportId={report.id} status={action} hasAfterPhotos={report.afterImages.length > 0} onClose={() => setAction(null)} onDone={() => { setAction(null); refresh(); }} />}

      {/* Read-only for an overseeing admin: every edit control below is disabled at once. */}
      <fieldset disabled={!d.canAct} className="m-0 min-w-0 border-0 p-0">
      <div className="grid gap-6 lg:grid-cols-[1.4fr_1fr]">
        <div className="space-y-6">
          {/* Proof of the fix belongs to the work: shown once it has started (and after closing). */}
          {(report.status === 'IN_PROGRESS' || report.status === 'CLOSED') && <AfterPhotosCard d={d} onChanged={refresh} />}
          <Gallery report={report} />
          <Card>
            <h2 className="mb-2 flex flex-wrap items-center gap-2 text-lg font-semibold">{tr('وصف المُبلّغ')}
              {report.descriptionOrigin === 'VOICE' && (
                <span className="rounded-full bg-brand-50 px-2.5 py-0.5 text-xs font-medium text-brand-800 dark:bg-brand-900/40 dark:text-brand-200">{tr('وصفه المُبلّغ بصوته')}</span>
              )}
              {report.descriptionOrigin && report.descriptionOrigin !== 'USER' && report.descriptionOrigin !== 'VOICE' && (
                <span className="rounded-full bg-surface-2 px-2.5 py-0.5 text-xs font-medium text-ink-2" title={tr('بدأ المُبلّغ من مسودة كتبها الذكاء الاصطناعي من الصورة')}>
                  {report.descriptionOrigin === 'AI_DRAFT' ? tr('مسودة آلية قبلها كما هي') : tr('مسودة آلية عدّلها المُبلّغ')}
                </span>
              )}
            </h2>
            <p className="whitespace-pre-line leading-7 text-ink-2">{report.description}</p>
            <p className="mt-3 text-sm text-muted">{tr('لوحظت:')}{' '}{dateTimeFormat.format(new Date(report.observedAt))}</p>
          </Card>
          <LocationCard d={d} />
          <ChatPanel reportId={report.id} />
          <NotesCard d={d} onChanged={refresh} />
        </div>

        <div className="space-y-6">
          <ClassificationCard d={d} onChanged={refresh} />
          <PriorityCard d={d} onChanged={refresh} />
          <AiCard d={d} />
          <AuthorCard d={d} />
          <Card>
            <h2 className="mb-4 text-lg font-semibold">{tr('سجل الحالة')}</h2>
            <Timeline history={d.history} />
          </Card>
        </div>
      </div>
      </fieldset>
    </>
  );
}

// ───────── Duplicate links ─────────

