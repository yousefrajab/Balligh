/** Deleted reports: who removed them and when; restore one, or delete it for good. */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArchiveRestore, ImageOff, Trash2 } from 'lucide-react';
import { StatusBadge } from '../../components/report';
import { ListSkeleton } from '../../components/brand';
import { Alert, Button, Card, PageHeader } from '../../components/ui';
import { del, get, post } from '../../lib/api';
import { timeAgo } from '../../lib/reports';
import type { ReportStatus } from '@balligh/shared';
import { categoryName, dateTimeFormat, errorText, tr } from '../../i18n';
import { EmptyArt } from '../../components/illustrations';

type Trashed = {
  id: number; reference: string; status: ReportStatus; summary: string; createdAt: string; deletedAt: string; deletedBy: 'AUTHOR' | 'ADMIN' | null;
  category: { nameAr: string; nameEn: string | null; color: string } | null; area: { name: string } | null; author: { name: string } | null; thumbUrl: string | null;
};

export function AdminTrashPage() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['admin', 'trash'], queryFn: () => get<{ reports: Trashed[] }>('/admin/trash') });
  const done = () => qc.invalidateQueries();
  const restore = useMutation({ mutationFn: (id: number) => post(`/admin/trash/${id}/restore`), onSuccess: done, meta: { success: tr('استُرجع البلاغ وعاد إلى مكانه.') } });
  const purge = useMutation({ mutationFn: (id: number) => del(`/admin/trash/${id}`), onSuccess: done, meta: { success: tr('حُذف البلاغ نهائياً.') } });

  return (
    <>
      <PageHeader title={tr('سلة المحذوفات')} subtitle={tr('البلاغات المحذوفة لا تظهر في أي مكان، لكنها محفوظة هنا. استرجعها، أو احذفها نهائياً مع صورها.')} />
      {q.isLoading && <ListSkeleton />}
      {q.isError && <Alert tone="error">{errorText(q.error)}</Alert>}
      {q.data && q.data.reports.length === 0 && <Card className="py-12 text-center"><EmptyArt Icon={Trash2} tone="slate" className="mb-4" /><p className="font-semibold">{tr('السلة فارغة')}</p><p className="text-sm text-muted">{tr('لم يُحذف أي بلاغ.')}</p></Card>}
      <div className="space-y-3">
        {q.data?.reports.map((r) => (
          <Card key={r.id} className="flex flex-wrap items-center gap-4">
            {r.thumbUrl
              ? <img src={r.thumbUrl} alt="" className="size-16 shrink-0 rounded-lg object-cover opacity-70 grayscale" />
              : <span className="flex size-16 shrink-0 items-center justify-center rounded-lg bg-surface-2 text-muted"><ImageOff className="size-5" /></span>}
            <div className="min-w-56 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <b dir="ltr">{r.reference}</b><StatusBadge status={r.status} />
                {r.category && <span className="text-sm text-ink-2">{categoryName(r.category)}</span>}
              </div>
              <p className="mt-1 line-clamp-1 text-sm text-ink-2">{r.summary}</p>
              <p className="mt-1 text-xs text-muted">
                {r.deletedBy === 'AUTHOR' ? tr('حذفه صاحبه') : tr('حذفه مدير النظام')} · {timeAgo(r.deletedAt)}
                {' · '}{tr('أُرسل')}{' '}{dateTimeFormat.format(new Date(r.createdAt))}{r.area ? ` · ${r.area.name}` : ''}{r.author ? ` · ${r.author.name}` : ''}
              </p>
            </div>
            <div className="flex gap-2">
              <Button size="sm" variant="secondary" loading={restore.isPending && restore.variables === r.id} onClick={() => restore.mutate(r.id)}>
                <ArchiveRestore className="size-4" />{' '}{tr('استرجاع')}
              </Button>
              <Button size="sm" variant="ghost" className="text-red-600" loading={purge.isPending && purge.variables === r.id}
                onClick={() => confirm(tr('حذف {0} نهائياً مع صوره؟ لا يمكن التراجع.', r.reference)) && purge.mutate(r.id)}>
                <Trash2 className="size-4" />{' '}{tr('حذف نهائي')}
              </Button>
            </div>
          </Card>
        ))}
      </div>
    </>
  );
}
