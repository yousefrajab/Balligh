import { LIMITS } from '@balligh/shared';
import multer from 'multer';
import { HttpError } from './errors.ts';

/** Report photos: kept in memory (they are re-encoded before storage), images only, size and count limited. */
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: LIMITS.maxImageBytes, files: LIMITS.maxImages },
  fileFilter: (_req, file, cb) => cb(null, file.mimetype.startsWith('image/')),
});

/** Multer errors (too big, too many) become readable API errors. */
export const uploadImages = (req: Parameters<ReturnType<typeof upload.array>>[0], res: Parameters<ReturnType<typeof upload.array>>[1], next: (e?: unknown) => void) =>
  upload.array('images', LIMITS.maxImages)(req, res, (err: unknown) => {
    if (err instanceof multer.MulterError) {
      return next(HttpError.badRequest(err.code === 'LIMIT_FILE_SIZE' ? 'reports.imageTooLarge' : 'reports.tooManyImages'));
    }
    next(err);
  });


/** A voice description: one WAV recording (the browser converts it), at most about two and a half minutes. */
export const VOICE_MAX_BYTES = 6 * 1024 * 1024;
const audioUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: VOICE_MAX_BYTES, files: 1 },
  fileFilter: (_req, file, cb) => cb(null, file.mimetype.startsWith('audio/')),
});
export const uploadAudio = (req: Parameters<ReturnType<typeof audioUpload.single>>[0], res: Parameters<ReturnType<typeof audioUpload.single>>[1], next: (e?: unknown) => void) =>
  audioUpload.single('audio')(req, res, (err: unknown) => {
    if (err instanceof multer.MulterError) return next(HttpError.badRequest('reports.voiceTooLong'));
    next(err);
  });

/** True for a real WAV file ("RIFF....WAVE"), whatever the declared type says. */
export const isWav = (b: Buffer) => b.length > 44 && b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WAVE';
