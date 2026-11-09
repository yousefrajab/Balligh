import { tr } from '../i18n';
/**
 * Shrinks a photo in the browser before upload (max 1920 px, JPEG): a 6 MB phone photo becomes ~400 KB,
 * which matters on weak connections. Formats the browser cannot decode (e.g. HEIC on some devices) are sent as-is;
 * the server re-encodes everything anyway.
 */
export async function compressImage(file: File, maxSide = 1920, quality = 0.85): Promise<File> {
  try {
    const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
    const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));
    if (!blob || blob.size >= file.size) return file;
    return new File([blob], file.name.replace(/\.\w+$/, '') + '.jpg', { type: 'image/jpeg' });
  } catch {
    return file;
  }
}

export const formatBytes = (n: number) => (n < 1024 * 1024 ? tr('{0} ك.ب', Math.round(n / 1024)) : tr('{0} م.ب', (n / 1024 / 1024).toFixed(1)));
