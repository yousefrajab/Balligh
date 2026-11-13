/** Changing a report's status, with the reason the reporter will see. */
import type { ReportStatus } from '@balligh/shared';
import { useMutation } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { Alert, Button, Modal } from '../../../components/ui';
import { post } from '../../../lib/api';
import type { } from '../../../lib/review';
import { errorText, t, tr } from '../../../i18n';

export const ACTION_VARIANT: Partial<Record<ReportStatus, 'primary' | 'secondary' | 'danger'>> = { VERIFIED: 'primary', REJECTED: 'danger' };

export const REASON_REQUIRED: ReportStatus[] = ['REJECTED', 'CLOSED'];

export function StatusDialog({ reportId, status, onClose, onDone, hasAfterPhotos = true }: { reportId: number; status: ReportStatus; onClose: () => void; onDone: () => void; hasAfterPhotos?: boolean }) {
  const [reason, setReason] = useState('');
  const required = REASON_REQUIRED.includes(status);
  const m = useMutation({ meta: { success: tr('تغيّرت حالة البلاغ إلى «{0}».', t(`status.${status}`)) }, mutationFn: () => post(`/review/reports/${reportId}/status`, { status, reason: reason.trim() || undefined }), onSuccess: onDone });
  const submit = (e: FormEvent) => { e.preventDefault(); m.mutate(); };

  return (
    <Modal title={t(`review.action.${status}`)} onClose={onClose}>
      <form onSubmit={submit}>
        {status === 'CLOSED' && !hasAfterPhotos && (
          <p className="mb-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-950/40 dark:text-amber-100">
            {tr('لا توجد صور «بعد المعالجة». يُنصح بإضافتها من بطاقة «إثبات المعالجة» قبل الإغلاق، فهي تبني ثقة الناس بالحل.')}
          </p>
        )}
        <p className="mb-4 text-sm text-ink-2">{t(`review.actionHint.${status}`)}</p>
        <label className="block">
          <span className="mb-1.5 block text-sm font-medium text-ink-2">
            {tr('السبب')}{' '}{required ? <span className="text-red-600">*</span> : <span className="text-muted">({t('common.optional')})</span>}
          </span>
          <textarea value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} rows={3} autoFocus required={required}
            placeholder={status === 'REJECTED' ? tr('مثال: الصورة لا تُظهر المشكلة الموصوفة.') : status === 'CLOSED' ? tr('مثال: أُزيلت النفايات بتاريخ اليوم.') : ''}
            className="w-full rounded-xl border border-line bg-surface p-3 text-sm focus:border-brand-500 focus:outline-none" />
          <span className="text-xs text-muted">{tr('يظهر السبب لصاحب البلاغ في سجل الحالة.')}</span>
        </label>
        {m.isError && <div className="mt-3"><Alert tone="error">{errorText(m.error)}</Alert></div>}
        <div className="mt-5 flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>{t('common.cancel')}</Button>
          <Button type="submit" variant={ACTION_VARIANT[status] ?? 'primary'} loading={m.isPending} disabled={required && !reason.trim()}>{tr('تأكيد')}</Button>
        </div>
      </form>
    </Modal>
  );
}

// ───────── Location + nearby reports ─────────
