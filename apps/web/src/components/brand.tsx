/**
 * The بلّغ mark: a map pin (the place) holding an alert sign (the problem), with two signal arcs
 * (it is being reported). Pure SVG so it stays sharp at any size; the same drawing is the favicon.
 */
import { cx } from './ui';
import { tr } from '../i18n';

export function BrandMark({ className, title }: { className?: string; title?: string }) {
  return (
    <svg viewBox="0 0 48 48" className={cx('text-brand-700 dark:text-brand-400', className)} role={title ? 'img' : undefined} aria-hidden={title ? undefined : true} aria-label={title}>
      {/* signal arcs, in the "problem" colour */}
      <path d="M8.2 11.5a17 17 0 0 0-2.6 9" fill="none" stroke="#d4541c" strokeWidth="2.6" strokeLinecap="round" />
      <path d="M39.8 11.5a17 17 0 0 1 2.6 9" fill="none" stroke="#d4541c" strokeWidth="2.6" strokeLinecap="round" />
      {/* the pin */}
      <path d="M24 5c-7.9 0-14.2 6.3-14.2 14 0 10.2 14.2 24 14.2 24s14.2-13.8 14.2-24C38.2 11.3 31.9 5 24 5z" fill="currentColor" />
      <circle cx="24" cy="19" r="8.2" fill="#fff" />
      {/* the alert sign */}
      <rect x="22.55" y="13.2" width="2.9" height="7.6" rx="1.45" fill="currentColor" />
      <circle cx="24" cy="23.9" r="1.7" fill="currentColor" />
    </svg>
  );
}

/** Full-screen first paint while the session is being checked: the mark, gently breathing. */
export function Splash() {
  return (
    <div className="grid min-h-screen place-items-center bg-canvas" role="status" aria-label={tr('جارٍ التحميل')}>
      <div className="flex flex-col items-center gap-3">
        <BrandMark className="size-16 animate-[pulse_1.6s_ease-in-out_infinite]" />
        <span className="text-xl font-bold text-ink">{tr('بلّغ')}</span>
      </div>
    </div>
  );
}

/** A placeholder shaped like the content that is loading. */
export function Skeleton({ className }: { className?: string }) {
  return <span className={cx('block animate-pulse rounded-lg bg-line/70', className)} aria-hidden />;
}

/** Loading state for list pages: rows (tables, queues, inboxes) or cards (galleries). */
export function ListSkeleton({ variant = 'rows', count = 5 }: { variant?: 'rows' | 'cards'; count?: number }) {
  if (variant === 'cards') {
    return (
      <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3" role="status" aria-label={tr('جارٍ التحميل')}>
        {Array.from({ length: count }, (_, i) => (
          <div key={i} className="overflow-hidden rounded-card border border-line bg-surface">
            <Skeleton className="aspect-[16/10] rounded-none" />
            <div className="space-y-2 p-4"><Skeleton className="h-4 w-1/3" /><Skeleton className="h-3 w-full" /><Skeleton className="h-3 w-2/3" /></div>
          </div>
        ))}
      </div>
    );
  }
  return (
    <div className="divide-y divide-line overflow-hidden rounded-card border border-line bg-surface" role="status" aria-label={tr('جارٍ التحميل')}>
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="flex items-center gap-4 p-4">
          <Skeleton className="size-12 shrink-0 rounded-xl" />
          <div className="flex-1 space-y-2"><Skeleton className="h-4 w-1/3" /><Skeleton className="h-3 w-3/4" /></div>
          <Skeleton className="h-6 w-16 rounded-full" />
        </div>
      ))}
    </div>
  );
}

/** The page area while a page's code is downloading: a thin top bar, so the layout stays put. */
export function PageLoading() {
  return (
    <div role="status" aria-label={tr('جارٍ التحميل')} className="fixed inset-x-0 top-0 z-50 h-0.5 overflow-hidden bg-brand-100 dark:bg-brand-900">
      <span className="block h-full w-1/3 animate-[page-load_1.1s_ease-in-out_infinite] bg-brand-600" />
    </div>
  );
}
