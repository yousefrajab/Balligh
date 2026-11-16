/** "Delete this report", with a window that says exactly what happens (it is kept and can be restored). */
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Archive, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { del } from '../lib/api';
import { errorText, t, tr } from '../i18n';
import { Alert, Button, Modal } from './ui';

export function DeleteReportButton({ reportId, reference, asAdmin = false, after }: { reportId: number; reference: string; asAdmin?: boolean; after: string }) {
  const [open, setOpen] = useState(false);
  const qc = useQueryClient();
  const navigate = useNavigate();
  const remove = useMutation({
    mutationFn: () => del(asAdmin ? `/admin/reports/${reportId}` : `/reports/${reportId}`),
    onSuccess: () => { qc.invalidateQueries(); navigate(after, { replace: true }); },
    meta: { success: tr('حُذف البلاغ {0}.', reference) },
  });
  return (
    <>
      <Button variant="ghost" size="sm" className="text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30" onClick={() => setOpen(true)}>
        <Trash2 className="size-4" />{' '}{tr('حذف البلاغ')}
      </Button>
      {open && (
        <Modal title={tr('حذف البلاغ {0}؟', reference)} onClose={() => setOpen(false)}>
          <div className="space-y-4">
            <ul className="space-y-2 text-sm text-ink-2">
              <li className="flex gap-2"><Trash2 className="mt-0.5 size-4 shrink-0 text-red-600" />{asAdmin
                ? tr('يختفي من الخريطة وقوائم المراجعة والإحصائيات، ومن قائمة صاحبه.')
                : tr('يختفي من «بلاغاتي» ومن الخريطة العامة، ولن يتابعه الفريق بعد الآن.')}</li>
              <li className="flex gap-2"><Archive className="mt-0.5 size-4 shrink-0 text-brand-600" />{tr('لا يُمحى نهائياً: يُحفظ في سجل المنصة، ويستطيع مدير النظام استرجاعه عند الحاجة.')}</li>
            </ul>
            {!asAdmin && <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-950/30 dark:text-amber-100">{tr('إن كانت المشكلة ما زالت قائمة، فالأفضل أن تُبقي البلاغ: هو صوت حيّك عند الجهة المسؤولة.')}</p>}
            {remove.isError && <Alert tone="error">{errorText(remove.error)}</Alert>}
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setOpen(false)}>{t('common.cancel')}</Button>
              <Button variant="danger" loading={remove.isPending} onClick={() => remove.mutate()}><Trash2 className="size-4" />{' '}{tr('نعم، احذفه')}</Button>
            </div>
          </div>
        </Modal>
      )}
    </>
  );
}
