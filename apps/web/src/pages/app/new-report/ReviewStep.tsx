/** Step 4: everything at a glance before sending. */
import { ScanSearch, WandSparkles } from 'lucide-react';
import { Link } from 'react-router';
import type { PickedLocation } from '../../../components/map';
import { CategoryChip } from '../../../components/report';
import { Alert } from '../../../components/ui';
import type { Category } from '../../../lib/reports';
import { LOCALE } from '../../../i18n';
import type { Photo } from './types';

// ───────── Step 4: review ─────────
export function ReviewRow({ label, step, children, onEdit }: { label: string; step: number; children: React.ReactNode; onEdit: (step: number) => void }) {
  return (
    <div className="flex flex-col gap-2 border-b border-line py-4 last:border-0 sm:flex-row sm:items-start">
      <div className="w-40 shrink-0 text-sm font-medium text-muted">{label}</div>
      <div className="min-w-0 flex-1">{children}</div>
      <button type="button" onClick={() => onEdit(step)} className="text-sm font-medium text-brand-700 dark:text-brand-300">تعديل</button>
    </div>
  );
}

export function ReviewStep({ photos, description, observedAt, location, category, onEdit, aiOrigin }: {
  photos: Photo[]; description: string; observedAt: string; location: PickedLocation; category: Category | null; onEdit: (step: number) => void; aiOrigin: string | null;
}) {
  return (
    <div>
      <h2 className="text-lg font-semibold">راجع بلاغك قبل الإرسال</h2>
      <div className="mt-3">
        <ReviewRow onEdit={onEdit} label="الصور" step={0}>
          <div className="flex gap-2">{photos.map((p) => <img key={p.preview} src={p.preview} alt="" className="size-16 rounded-lg object-cover" />)}</div>
        </ReviewRow>
        <ReviewRow onEdit={onEdit} label="الوصف" step={1}>
          <p className="whitespace-pre-line text-ink-2">{description}</p>
          {aiOrigin && <p className="mt-1 inline-flex items-center gap-1 text-xs text-muted"><WandSparkles className="size-3.5" /> {aiOrigin}</p>}
        </ReviewRow>
        <ReviewRow onEdit={onEdit} label="نوع المشكلة" step={1}>
          {category ? <CategoryChip category={category} /> : <span className="inline-flex items-center gap-1.5 text-ink-2"><ScanSearch className="size-4 text-brand-600" /> يُصنَّف تلقائياً</span>}
        </ReviewRow>
        <ReviewRow onEdit={onEdit} label="الوقت" step={1}><span className="text-ink-2">{new Date(observedAt).toLocaleString(LOCALE)}</span></ReviewRow>
        <ReviewRow onEdit={onEdit} label="الموقع" step={2}><span className="text-ink-2" dir="ltr">{location.latitude.toFixed(6)}, {location.longitude.toFixed(6)}</span></ReviewRow>
      </div>
      <Alert tone="info">
        بعد الإرسال يحلل Gemini الصور والوصف ويقترح التصنيف ودرجة الخطورة. يمكنك مراجعة الاقتراح وتصحيحه في صفحة البلاغ.{' '}
        <Link to="/privacy" className="underline">كيف نحمي بياناتك؟</Link>
      </Alert>
    </div>
  );
}
