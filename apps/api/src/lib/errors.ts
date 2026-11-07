import type { ErrorRequestHandler, RequestHandler } from 'express';
import { ZodError } from 'zod';

/**
 * Errors the client should see. `code` is a stable, translatable key (e.g. "auth.invalidCredentials");
 * the web app turns it into Arabic or English text.
 */
export class HttpError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    public readonly details?: unknown,
  ) {
    super(code);
  }

  static badRequest(code = 'errors.badRequest', details?: unknown) { return new HttpError(400, code, details); }
  static unauthorized(code = 'errors.unauthorized') { return new HttpError(401, code); }
  static forbidden(code = 'errors.forbidden') { return new HttpError(403, code); }
  static notFound(code = 'errors.notFound') { return new HttpError(404, code); }
  static conflict(code = 'errors.conflict') { return new HttpError(409, code); }
  static tooMany(code = 'errors.tooManyRequests') { return new HttpError(429, code); }
}

export const notFoundHandler: RequestHandler = (_req, _res, next) => next(HttpError.notFound('errors.routeNotFound'));

export const errorHandler: ErrorRequestHandler = (err, req, res, _next) => {
  if (err instanceof ZodError) {
    // First problem per field (e.g. "too short" before "needs a digit").
    const fields: Record<string, string> = {};
    for (const issue of err.issues) fields[issue.path.join('.') || '_'] ??= issue.message;
    res.status(422).json({ error: 'errors.validation', fields });
    return;
  }
  if (err instanceof HttpError) {
    res.status(err.status).json({ error: err.code, details: err.details });
    return;
  }
  // Unexpected: log the details, never send them to the browser.
  const ref = Math.random().toString(36).slice(2, 10).toUpperCase();
  console.error(`[${ref}] ${req.method} ${req.originalUrl}`, err);
  res.status(500).json({ error: 'errors.server', ref });
};
