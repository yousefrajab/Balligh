import type { ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router';
import { Spinner } from '../components/ui';
import { useSession } from './session';

/** Signed-in users only; guests go to /login and come back afterwards. */
export function RequireAuth({ children, access }: { children: ReactNode; access?: 'reviewer' | 'orgAdmin' | 'admin' }) {
  const session = useSession();
  const location = useLocation();

  if (session.loading) return <div className="grid min-h-[50vh] place-items-center"><Spinner /></div>;
  if (!session.user) return <Navigate to={`/login?next=${encodeURIComponent(location.pathname + location.search)}`} replace />;

  const allowed =
    !access ||
    (access === 'admin' && session.isAdmin) ||
    (access === 'orgAdmin' && (session.isOrgAdmin || session.isAdmin)) ||
    (access === 'reviewer' && session.isReviewer);
  if (!allowed) return <Navigate to="/app" replace />;

  return <>{children}</>;
}

/** Login/register pages: signed-in users skip straight to their dashboard. */
export function GuestOnly({ children }: { children: ReactNode }) {
  const session = useSession();
  if (session.loading) return <div className="grid min-h-[50vh] place-items-center"><Spinner /></div>;
  if (session.user) {
    // Keep a pending "next" (e.g. an invitation link) after signing in.
    const next = new URLSearchParams(window.location.search).get('next');
    return <Navigate to={next && next.startsWith('/') && !next.startsWith('//') ? next : '/app'} replace />;
  }
  return <>{children}</>;
}
