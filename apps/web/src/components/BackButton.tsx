import { ArrowRight } from 'lucide-react';
import { useLocation, useNavigate } from 'react-router';
import { cx } from './ui';
import { t } from '../i18n';

/** Home pages of each area: there is no "previous step" above them. */
const ROOTS = new Set(['/', '/app']);

/**
 * Where "back" goes when the page was opened directly (from an email, a shared link, a refresh in a
 * new tab): one level up, skipping addresses that are not pages of their own.
 */
export function parentPath(pathname: string): string {
  const path = pathname.replace(/\/+$/, '') || '/';
  if (/^\/reports\/[^/]+$/.test(path)) return '/map';           // a public report → the map
  if (/^\/track\/[^/]+$/.test(path)) return '/';
  if (/^\/print\//.test(path)) return '/app';
  if (/^\/app\/org\/[^/]+$/.test(path)) return '/app';           // /app/org is not a page
  if (/^\/app\/review\/(duplicates|map|health)$/.test(path)) return '/app/review';
  if (['/login', '/register'].includes(path)) return '/';
  if (['/forgot-password', '/reset-password', '/verify-email', '/confirm-email', '/invite'].includes(path)) return '/login';
  const up = path.slice(0, path.lastIndexOf('/')) || '/';
  return up;
}

/**
 * "Back to the previous step", the same on every page: it returns to where the person really came
 * from inside the site (keeping that page's filters and scroll); when the page was opened from
 * outside, it goes one level up instead of leaving the site.
 */
export function BackButton({ className }: { className?: string }) {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  if (ROOTS.has(pathname.replace(/\/+$/, '') || '/')) return null;

  const goBack = () => {
    // React Router numbers the entries it creates: idx > 0 means there is a page of ours behind this one.
    const idx = (window.history.state as { idx?: number } | null)?.idx ?? 0;
    if (idx > 0) navigate(-1);
    else navigate(parentPath(pathname), { replace: true });
  };

  return (
    <button type="button" onClick={goBack} title={t('nav.back')} aria-label={t('nav.back')}
      className={cx('flex h-10 shrink-0 items-center gap-1.5 rounded-xl px-2.5 text-sm font-medium text-ink-2 hover:bg-surface-2 hover:text-ink', className)}>
      <ArrowRight className="flip-ltr size-5" aria-hidden />
      <span className="hidden sm:inline">{t('nav.back')}</span>
    </button>
  );
}
