/** The team's proof of the fix: "after" photos, compared by the AI with the report's photos. */
import { useMutation } from '@tanstack/react-query';
import { Camera, ImagePlus, Trash2 } from 'lucide-react';
import { useRef } from 'react';
import { BeforeAfter, FeedbackList } from '../../../components/resolution';
import { Alert, Button, Card } from '../../../components/ui';
import { api, del } from '../../../lib/api';
import { compressImage } from '../../../lib/images';
import type { ReviewDetails } from '../../../lib/review';
import { errorText, tr } from '../../../i18n';

// Same rule as the server: proof of the fix only once the work has started.
const CAN_ADD = ['IN_PROGRESS', 'CLOSED'];

export function AfterPhotosCard({ d, onChanged }: { d: ReviewDetails; onChanged: () => void }) {
  const { report } = d;
  const input = useRef<HTMLInputElement>(null);
  const upload = useMutation({
    mutationFn: async (files: File[]) => {
      const fd = new FormData();
      for (const f of files) fd.append('images', await compressImage(f));
      return api(`/review/reports/${report.id}/resolution`, { method: 'POST', body: fd });
    },
    onSuccess: onChanged,
    meta: { success: tr('أُضيفت صور ما بعد المعالجة. يقارنها الذكاء الاصطناعي الآن بصور البلاغ.') },
  });
  const remove = useMutation({
    mutationFn: (id: number) => del(`/review/resolution-images/${id}`),
    onSuccess: onChanged,
    meta: { success: tr('حُذفت الصورة.'), errorToast: true },
  });
  const canAdd = CAN_ADD.includes(report.status) && report.afterImages.length < 4;

  if (!CAN_ADD.includes(report.status) && !report.afterImages.length && !report.feedback.length) return null;
  return (
    <div className="space-y-6">
      <BeforeAfter before={report.images} after={report.afterImages} check={report.resolutionCheck} />
      <Card>
        <h2 className="mb-1 flex items-center gap-2 text-lg font-semibold"><Camera className="size-5 text-brand-600" /> {tr('إثبات المعالجة')}</h2>
        <p className="mb-3 text-sm text-ink-2">{tr('صوّر المكان بعد الحل من الزاوية نفسها. يراها صاحب البلاغ والعامة إلى جانب صورة «قبل»، ويقارنها الذكاء الاصطناعي.')}</p>
        {report.afterImages.length > 0 && (
          <div className="mb-3 flex flex-wrap gap-2">
            {report.afterImages.map((im) => (
              <div key={im.id} className="relative">
                <img src={im.thumbUrl} alt={tr('صورة بعد المعالجة')} className="size-20 rounded-lg object-cover" />
                <button type="button" onClick={() => remove.mutate(im.id)} aria-label={tr('حذف الصورة')}
                  className="absolute -top-2 -end-2 flex size-7 items-center justify-center rounded-full bg-surface text-red-600 shadow ring-1 ring-line">
                  <Trash2 className="size-4" />
                </button>
              </div>
            ))}
          </div>
        )}
        {canAdd && (
          <>
            <input ref={input} type="file" accept="image/*" multiple hidden
              onChange={(e) => { const files = [...(e.target.files ?? [])].slice(0, 4 - report.afterImages.length); if (files.length) upload.mutate(files); e.target.value = ''; }} />
            <Button size="sm" variant="secondary" loading={upload.isPending} onClick={() => input.current?.click()}>
              <ImagePlus className="size-4" /> {tr('أضف صور ما بعد المعالجة')}
            </Button>
          </>
        )}
        {upload.isError && <div className="mt-3"><Alert tone="error">{errorText(upload.error)}</Alert></div>}
        {report.reopenCount > 0 && <p className="mt-3 text-sm font-medium text-amber-700 dark:text-amber-300">{tr('أعاد المُبلّغ فتح هذا البلاغ {0} مرة.', report.reopenCount)}</p>}
        {report.feedback.length > 0 && <div className="mt-3"><FeedbackList feedback={report.feedback} /></div>}
      </Card>
    </div>
  );
}
