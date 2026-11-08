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

