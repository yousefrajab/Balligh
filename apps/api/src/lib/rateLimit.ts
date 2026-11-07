import type { NextFunction, Request, Response } from 'express';
import { HttpError } from './errors.ts';

/**
 * Small in-memory fixed-window limiter (one process is enough for this project).
 * key: what to count by (IP, IP+email…). Returns 429 with Retry-After when exceeded.
 */
export function rateLimit(opts: { windowMs: number; max: number; key?: (req: Request) => string }) {
  const hits = new Map<string, { count: number; resetAt: number }>();

  return (req: Request, res: Response, next: NextFunction) => {
    if (process.env.NODE_ENV === 'test' && !req.headers['x-test-rate-limit']) return next();
    const now = Date.now();
    const key = (opts.key ?? ((r) => r.ip ?? 'unknown'))(req);
    let entry = hits.get(key);
    if (!entry || entry.resetAt <= now) {
      entry = { count: 0, resetAt: now + opts.windowMs };
      hits.set(key, entry);
    }
    entry.count++;
    if (entry.count > opts.max) {
      res.setHeader('Retry-After', Math.ceil((entry.resetAt - now) / 1000));
      return next(HttpError.tooMany());
    }
    if (hits.size > 10_000) {
      for (const [k, v] of hits) if (v.resetAt <= now) hits.delete(k);
    }
    next();
  };
}
