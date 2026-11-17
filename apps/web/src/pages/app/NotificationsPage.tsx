import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell, BellOff, CheckCheck } from 'lucide-react';
import { Link, useSearchParams } from 'react-router';
import { Alert, Button, cx, PageHeader } from '../../components/ui';
import { ListSkeleton } from '../../components/brand';
import { get, post } from '../../lib/api';
import { timeAgo } from '../../lib/reports';
import { notificationText, type Notification } from '../../lib/review';
import { errorText, numberFormat, tr } from '../../i18n';
import { EmptyArt } from '../../components/illustrations';

type Page = { notifications: Notification[]; total: number; unread: number; page: number };

/** SPEC page 22: the signed-in user's notifications. Opening one marks it read. */
export function NotificationsPage() {
  const [params, setParams] = useSearchParams();
  const unreadOnly = params.get('unread') === 'true';
  const page = Number(params.get('page') ?? 1);
  const qc = useQueryClient();
  const qs = new URLSearchParams({ page: String(page), ...(unreadOnly ? { unread: 'true' } : {}) });
  const q = useQuery({ queryKey: ['notifications', qs.toString()], queryFn: () => get<Page>(`/notifications?${qs}`), placeholderData: keepPreviousData });
  const refresh = () => qc.invalidateQueries({ queryKey: ['notifications'] });
  const readAll = useMutation({ meta: { success: tr('عُلّمت كل الإشعارات كمقروءة.'), errorToast: true }, mutationFn: () => post('/notifications/read-all'), onSuccess: refresh });
  const readOne = useMutation({ mutationFn: (id: number) => post(`/notifications/${id}/read`), onSuccess: refresh });
  const pages = q.data ? Math.max(1, Math.ceil(q.data.total / 20)) : 1;

  return (
    <>
      <PageHeader title={tr('الإشعارات')} subtitle={tr('ما يحدث لبلاغاتك: المراجعة، التوثيق، التأكيدات.')}
        actions={!!q.data?.unread && <Button variant="secondary" loading={readAll.isPending} onClick={() => readAll.mutate()}><CheckCheck className="size-5" />{' '}{tr('تعليم الكل كمقروء')}</Button>} />

      <div className="mb-4 flex gap-2" role="tablist">
        {[{ v: false, label: tr('الكل') }, { v: true, label: tr('غير المقروءة ({0})', numberFormat.format(q.data?.unread ?? 0)) }].map(({ v, label }) => (
          <button key={label} role="tab" aria-selected={unreadOnly === v} onClick={() => setParams(v ? { unread: 'true' } : {}, { replace: true })}
            className={cx('rounded-full px-4 py-1.5 text-sm font-medium', unreadOnly === v ? 'bg-brand-600 text-white' : 'bg-surface text-ink-2 ring-1 ring-line')}>
            {label}
          </button>
        ))}
      </div>

      {q.isLoading && <ListSkeleton />}
      {q.isError && <Alert tone="error">{errorText(q.error)}</Alert>}
      {q.data?.notifications.length === 0 && (
        <div className="flex flex-col items-center rounded-card border border-dashed border-line bg-surface px-6 py-16 text-center">
          <EmptyArt Icon={BellOff} tone="amber" />
          <p className="mt-4 text-lg font-semibold">{unreadOnly ? tr('لا إشعارات جديدة') : tr('لا إشعارات بعد')}</p>
        </div>
      )}
      {!!q.data?.notifications.length && (
        <ul className="divide-y divide-line overflow-hidden rounded-card border border-line bg-surface">
          {q.data.notifications.map((n) => {
            const reportId = (n.data as { reportId?: number }).reportId;
            return (
              <li key={n.id}>
                <Link to={n.type === 'health.alert' ? '/app/review/health' : !reportId ? '#' : n.type === 'report.reopened' || n.type === 'report.urgentInArea' ? `/app/review/${reportId}` : `/app/reports/${reportId}`} onClick={() => !n.readAt && readOne.mutate(n.id)}
                  className={cx('flex gap-3 p-4 hover:bg-surface-2', !n.readAt && 'bg-brand-50/60 dark:bg-brand-900/20')}>
                  <span className={cx('mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-full', n.readAt ? 'bg-surface-2 text-muted' : 'bg-brand-600 text-white')}>
                    <Bell className="size-4" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className={cx('block', !n.readAt && 'font-semibold')}>{notificationText(n)}</span>
                    {typeof n.data.reason === 'string' && n.data.reason && <span className="mt-1 block text-sm text-ink-2">{tr('السبب:')}{' '}{n.data.reason}</span>}
                    <span className="mt-1 block text-xs text-muted">{timeAgo(n.createdAt)}</span>
                  </span>
                  {!n.readAt && <span className="mt-2 size-2.5 shrink-0 rounded-full bg-brand-600" aria-label={tr('غير مقروء')} />}
                </Link>
              </li>
            );
          })}
        </ul>
      )}

      {pages > 1 && (
        <nav className="mt-6 flex items-center justify-center gap-3" aria-label={tr('الصفحات')}>
          <Button variant="secondary" size="sm" disabled={page <= 1} onClick={() => setParams({ ...(unreadOnly ? { unread: 'true' } : {}), page: String(page - 1) })}>{tr('السابق')}</Button>
          <span className="text-sm text-ink-2">{tr('صفحة {0} من {1}', numberFormat.format(page), numberFormat.format(pages))}</span>
          <Button variant="secondary" size="sm" disabled={page >= pages} onClick={() => setParams({ ...(unreadOnly ? { unread: 'true' } : {}), page: String(page + 1) })}>{tr('التالي')}</Button>
        </nav>
      )}
    </>
  );
}

/** Header bell with the unread count, refreshed every 30 seconds. */
export function NotificationBell() {
  const q = useQuery({ queryKey: ['notifications', 'count'], queryFn: () => get<{ unread: number }>('/notifications/unread-count'), refetchInterval: 30_000 });
  const n = q.data?.unread ?? 0;
  return (
    <Link to="/app/notifications" className="relative flex size-10 items-center justify-center rounded-xl text-ink-2 hover:bg-surface-2"
      aria-label={n ? tr('الإشعارات، {0} غير مقروءة', numberFormat.format(n)) : tr('الإشعارات')} title={tr('الإشعارات')}>
      <Bell className="size-5" />
      {n > 0 && (
        <span className="absolute top-1 end-1 flex min-w-[18px] items-center justify-center rounded-full bg-red-600 px-1 text-[11px] font-bold leading-[18px] text-white">
          {n > 99 ? '99+' : numberFormat.format(n)}
        </span>
      )}
    </Link>
  );
}
