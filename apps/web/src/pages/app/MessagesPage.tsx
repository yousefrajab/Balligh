import { useQuery } from '@tanstack/react-query';
import { ArrowRight, ExternalLink, ImageOff, MessagesSquare } from 'lucide-react';
import { Link, useParams, useSearchParams } from 'react-router';
import { useSession } from '../../auth/session';
import { ChatPanel, useChatUnread, unreadLabel } from '../../components/chat';
import { Alert, cx, PageHeader } from '../../components/ui';
import { ListSkeleton } from '../../components/brand';
import { get } from '../../lib/api';
import type { Conversation } from '../../lib/chat';
import { timeAgo } from '../../lib/reports';
import { errorText, tr } from '../../i18n';
import { EmptyArt } from '../../components/illustrations';

/** Conversations inbox: about my reports, and (for reviewers) with reporters in my organization's areas. */
export function MessagesPage() {
  const session = useSession();
  const [params, setParams] = useSearchParams();
  // Reviewers start on their team's conversations; everyone can switch to the ones about their own reports.
  const as = session.isReviewer && params.get('as') !== 'REPORTER' ? 'STAFF' : 'REPORTER';
  const unread = useChatUnread();
  const q = useQuery({ queryKey: ['chat', 'inbox', as], queryFn: () => get<{ conversations: Conversation[] }>(`/conversations?as=${as}`) });

  return (
    <>
      <PageHeader title={tr('المحادثات')} subtitle={as === 'STAFF' ? tr('رسائل المُبلّغين في مناطق منظمتك.') : tr('تواصلك مع الجهات المسؤولة عن بلاغاتك.')} />
      {session.isReviewer && (
        <div className="mb-4 flex gap-2" role="tablist">
          {(['STAFF', 'REPORTER'] as const).map((v) => {
            const n = v === 'STAFF' ? unread.data?.staff : unread.data?.reporter;
            return (
              <button key={v} role="tab" aria-selected={as === v} onClick={() => setParams({ as: v }, { replace: true })}
                className={cx('inline-flex items-center gap-2 rounded-full px-4 py-1.5 text-sm font-medium', as === v ? 'bg-brand-700 text-white' : 'bg-surface text-ink-2 ring-1 ring-line')}>
                {v === 'STAFF' ? tr('مع المُبلّغين') : tr('عن بلاغاتي')}
                {!!n && <span className="rounded-full bg-signal-500 px-1.5 text-xs text-white">{unreadLabel(n)}</span>}
              </button>
            );
          })}
        </div>
      )}
      {q.isLoading && <ListSkeleton />}
      {q.isError && <Alert tone="error">{errorText(q.error)}</Alert>}
      {q.data?.conversations.length === 0 && (
        <div className="flex flex-col items-center rounded-card border border-dashed border-line bg-surface px-6 py-14 text-center">
          <EmptyArt Icon={MessagesSquare} />
          <p className="mt-4 font-semibold">{tr('لا محادثات بعد')}</p>
          <p className="mt-1 max-w-sm text-sm text-ink-2">
            {as === 'STAFF' ? tr('حين يكتب مُبلّغ عن بلاغ في مناطقكم، تظهر رسالته هنا.') : tr('افتح أي بلاغ من «بلاغاتي» واكتب للفريق المسؤول عن منطقتك.')}
          </p>
        </div>
      )}
      {!!q.data?.conversations.length && (
        <ul className="divide-y divide-line overflow-hidden rounded-card border border-line bg-surface">
          {q.data.conversations.map((c) => (
            <li key={c.reportId}>
              <Link to={`/app/messages/${c.reportId}`} className={cx('flex items-center gap-3 p-3.5 hover:bg-surface-2', c.unread && 'bg-brand-50/60 dark:bg-brand-900/20')}>
                <span className="relative size-14 shrink-0 overflow-hidden rounded-xl bg-surface-2">
                  {c.thumbUrl ? <img src={c.thumbUrl} alt="" className="size-full object-cover" /> : <ImageOff className="m-auto mt-4 size-5 text-muted" />}
                  <span className="absolute bottom-1 start-1 size-2.5 rounded-full ring-2 ring-white" style={{ background: c.color }} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-2">
                    <span className={cx('truncate', c.unread ? 'font-bold' : 'font-semibold')}>{c.counterpart}</span>
                    <span className="ms-auto shrink-0 text-xs text-muted">{timeAgo(c.lastMessageAt)}</span>
                  </span>
                  <span className="block truncate text-xs text-muted">{c.title} · <span dir="ltr">{c.reference}</span>{c.area ? ` · ${c.area}` : ''}</span>
                  <span className={cx('mt-0.5 block truncate text-sm', c.unread ? 'text-ink' : 'text-ink-2')}>
                    {c.last && ((as === 'STAFF' && c.last.side === 'STAFF') || (as === 'REPORTER' && c.last.side === 'REPORTER') ? tr('أنت: ') : '')}{c.last?.body}
                  </span>
                </span>
                {c.unread && <span className="size-2.5 shrink-0 rounded-full bg-signal-500" aria-label={tr('غير مقروءة')} />}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

/** One conversation, full height (comfortable on phones), with a link to the report. */
export function ThreadPage() {
  const reportId = Number(useParams().reportId);
  const session = useSession();
  const back = session.isReviewer ? '/app/messages' : '/app/messages?as=REPORTER';
  return (
    <div className="flex h-[calc(100dvh-4rem-2rem-5rem)] min-h-[420px] flex-col sm:h-[calc(100dvh-4rem-3rem-5rem)] lg:h-[calc(100dvh-4rem-4rem)]">
      <div className="mb-3 flex items-center justify-between gap-3">
        <Link to={back} className="inline-flex items-center gap-1 text-sm font-medium text-ink-2 hover:text-ink"><ArrowRight className="flip-ltr size-4" />{' '}{tr('المحادثات')}</Link>
        <ReportLink reportId={reportId} />
      </div>
      <ChatPanel reportId={reportId} tall className="min-h-0 flex-1" />
    </div>
  );
}

function ReportLink({ reportId }: { reportId: number }) {
  const thread = useQuery({ queryKey: ['chat', reportId], queryFn: () => get<{ side: string }>(`/conversations/${reportId}`) });
  if (!thread.data) return null;
  const to = thread.data.side === 'STAFF' ? `/app/review/${reportId}` : `/app/reports/${reportId}`;
  return (
    <Link to={to} className="inline-flex items-center gap-1.5 text-sm font-semibold text-brand-700 dark:text-brand-300">
      {thread.data.side === 'STAFF' ? tr('مراجعة البلاغ') : tr('تفاصيل البلاغ')} <ExternalLink className="size-3.5" />
    </Link>
  );
}

