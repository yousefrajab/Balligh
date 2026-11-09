/** Step 1: photos (camera or files), compressed in the browser. */
import { LIMITS } from '@balligh/shared';
import { Camera, ImagePlus, ShieldCheck, Trash2 } from 'lucide-react';
import { useRef, useState } from 'react';
import { compressImage, formatBytes } from '../../../lib/images';
import { numberFormat, t, tr } from '../../../i18n';
import type { Photo } from './types';

// ───────── Step 1: photos ─────────
export function PhotosStep({ photos, setPhotos, setError }: { photos: Photo[]; setPhotos: (p: Photo[]) => void; setError: (e: string | null) => void }) {
  const fileInput = useRef<HTMLInputElement>(null);
  const cameraInput = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);

  async function add(list: FileList | null) {
    if (!list) return;
    setError(null);
    const room = LIMITS.maxImages - photos.length;
    const files = [...list].filter((f) => f.type.startsWith('image/') || /\.(heic|heif)$/i.test(f.name)).slice(0, room);
    if (list.length > room) setError(tr('يمكنك إضافة {0} صور كحد أقصى.', numberFormat.format(LIMITS.maxImages)));
    setBusy(true);
    const added: Photo[] = [];
    for (const f of files) {
      const file = await compressImage(f);
      if (file.size > LIMITS.maxImageBytes) { setError(t('reports.imageTooLarge')); continue; }
      added.push({ file, preview: URL.createObjectURL(file) });
    }
    setBusy(false);
    setPhotos([...photos, ...added]);
  }

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-lg font-semibold">{tr('صور المشكلة')}</h2>
        <p className="mt-1 text-sm text-ink-2">{tr('صورة واضحة للمشكلة نفسها (حتى')}{' '}{numberFormat.format(LIMITS.maxImages)}{' '}{tr('صور). تجنّب تصوير وجوه الأشخاص.')}</p>
      </div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {photos.map((p, i) => (
          <figure key={p.preview} className="group relative aspect-square overflow-hidden rounded-xl border border-line">
            <img src={p.preview} alt={tr('صورة {0}', i + 1)} className="size-full object-cover" />
            <figcaption className="absolute inset-x-0 bottom-0 bg-black/50 px-2 py-1 text-xs text-white">{formatBytes(p.file.size)}</figcaption>
            <button type="button" onClick={() => { URL.revokeObjectURL(p.preview); setPhotos(photos.filter((x) => x !== p)); }}
              className="absolute top-2 end-2 flex size-8 items-center justify-center rounded-full bg-black/60 text-white hover:bg-red-600" aria-label={tr('حذف الصورة')}>
              <Trash2 className="size-4" />
            </button>
          </figure>
        ))}
        {photos.length < LIMITS.maxImages && (
          <>
            <button type="button" onClick={() => cameraInput.current?.click()} disabled={busy}
              className="flex aspect-square flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-brand-300 bg-brand-50/50 text-brand-700 hover:bg-brand-50 dark:border-brand-700 dark:bg-brand-900/20 dark:text-brand-300 sm:hidden">
              <Camera className="size-8" /> <span className="text-sm font-semibold">{tr('التقط صورة')}</span>
            </button>
            <button type="button" onClick={() => fileInput.current?.click()} disabled={busy}
              className="flex aspect-square flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-line text-ink-2 hover:border-brand-300 hover:text-brand-700">
              <ImagePlus className="size-8" /> <span className="text-sm font-semibold">{busy ? tr('جارٍ التجهيز…') : tr('اختر من الجهاز')}</span>
            </button>
          </>
        )}
      </div>
      <input ref={fileInput} type="file" accept="image/*" multiple hidden onChange={(e) => { add(e.target.files); e.target.value = ''; }} />
      <input ref={cameraInput} type="file" accept="image/*" capture="environment" hidden onChange={(e) => { add(e.target.files); e.target.value = ''; }} />
      <p className="flex items-center gap-2 text-sm text-muted"><ShieldCheck className="size-4 text-brand-600" />{' '}{tr('نزيل بيانات الموقع والكاميرا من الصور قبل حفظها.')}</p>
    </div>
  );
}
