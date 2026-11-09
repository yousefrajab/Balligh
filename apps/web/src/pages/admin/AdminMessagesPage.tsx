import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Mail, MailOpen, Reply } from 'lucide-react';
import { useState } from 'react';
import { Alert, Button, Card, cx, PageHeader } from '../../components/ui';
import { ListSkeleton } from '../../components/brand';
import { get, post } from '../../lib/api';
import { timeAgo } from '../../lib/reports';
import { dateTimeFormat, errorText, numberFormat, tr } from '../../i18n';

type Message = { id: number; name: string; email: string; subject: string; body: string; readAt: string | null; createdAt: string };

/** Messages sent from the public contact page (SPEC page 9 sends them here). */
export function AdminMessagesPage() {
  const qc = useQueryClient();
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState<number | null>(null);
  const q = useQuery({
    queryKey: ['admin', 'messages', unreadOnly, page],
    queryFn: () => get<{ messages: Message[]; total: number; unread: number; pageSize: number }>(`/admin/messages?page=${page}${unreadOnly ? '&unread=true' : ''}`),
    placeholderData: keepPreviousData,
  });
  const read = useMutation({ mutationFn: (id: number) => post(`/admin/messages/${id}/read`), onSuccess: () => qc.invalidateQueries({ queryKey: ['admin'] }) });
  const pages = q.data ? Math.max(1, Math.ceil(q.data.total / q.data.pageSize)) : 1;

  return (
    <>
      <PageHeader title={tr('رسائل التواصل')} subtitle={tr('ما يصل من نموذج «تواصل معنا» في الموقع العام.')} />
      <div className="mb-4 flex gap-2" role="tablist">
        {[false, true].map((v) => (
          <button key={String(v)} role="tab" aria-selected={unreadOnly === v} onClick={() => { setUnreadOnly(v); setPage(1); }}
            className={cx('rounded-full px-4 py-1.5 text-sm font-medium', unreadOnly === v ? 'bg-brand-600 text-white' : 'bg-surface text-ink-2 ring-1 ring-line')}>
            {v ? tr('غير المقروءة ({0})', numberFormat.format(q.data?.unread ?? 0)) : tr('الكل')}
          </button>
        ))}
      </div>
      {q.isLoading && <ListSkeleton />}
      {q.isError && <Alert tone="error">{errorText(q.error)}</Alert>}
      {q.data?.messages.length === 0 && <Card className="text-center text-muted">{tr('لا رسائل.')}</Card>}
      {!!q.data?.messages.length && (
        <Card className="p-0">
          <ul className="divide-y divide-line">
            {q.data.messages.map((m) => (
              <li key={m.id}>
                <button type="button" aria-expanded={open === m.id} onClick={() => { setOpen(open === m.id ? null : m.id); if (!m.readAt) read.mutate(m.id); }}
                  className={cx('flex w-full items-start gap-3 p-4 text-start hover:bg-surface-2', !m.readAt && 'bg-brand-50/50 dark:bg-brand-900/15')}>
                  {m.readAt ? <MailOpen className="mt-0.5 size-5 text-muted" /> : <Mail className="mt-0.5 size-5 text-brand-600" />}
                  <span className="min-w-0 flex-1">
                    <span className={cx('block truncate', !m.readAt && 'font-semibold')}>{m.subject}</span>
                    <span className="block text-sm text-muted">{m.name} · <span dir="ltr">{m.email}</span></span>
                  </span>
                  <span className="shrink-0 text-xs text-muted" title={dateTimeFormat.format(new Date(m.createdAt))}>{timeAgo(m.createdAt)}</span>
                </button>
                {open === m.id && (
                  <div className="px-12 pb-4">
                    <p className="whitespace-pre-line leading-7 text-ink-2">{m.body}</p>
                    <a href={`mailto:${m.email}?subject=${encodeURIComponent(tr('رد: {0}', m.subject))}`} className="mt-3 inline-flex items-center gap-1.5 text-sm font-medium text-brand-700 dark:text-brand-300">
                      <Reply className="size-4" />{' '}{tr('الرد بالبريد')}
                    </a>
                  </div>
                )}
              </li>
            ))}
          </ul>
        </Card>
      )}
      {pages > 1 && (
        <nav className="mt-6 flex items-center justify-center gap-3" aria-label={tr('الصفحات')}>
          <Button variant="secondary" size="sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>{tr('السابق')}</Button>
          <span className="text-sm text-ink-2">{tr('صفحة {0} من {1}', numberFormat.format(page), numberFormat.format(pages))}</span>
          <Button variant="secondary" size="sm" disabled={page >= pages} onClick={() => setPage(page + 1)}>{tr('التالي')}</Button>
        </nav>
      )}
    </>
  );
}
