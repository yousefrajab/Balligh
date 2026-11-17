import type { NotificationPrefs } from '@balligh/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { createContext, useCallback, useContext, type ReactNode } from 'react';
import { ApiError, get, post } from '../lib/api';

export type SessionUser = {
  id: number;
  name: string;
  email: string;
  role: 'USER' | 'ADMIN';
  emailVerified: boolean;
  phone: string | null;
  locale: string;
  notificationPrefs: NotificationPrefs;
  memberships: { organizationId: number; organizationName: string; role: 'REVIEWER' | 'ORG_ADMIN' }[];
  /** false for an account created with Google that never set a password. */
  hasPassword: boolean;
  googleLinked: boolean;
  /** A new email waiting for confirmation from its inbox. */
  pendingEmail: string | null;
  /** Two-step sign-in (authenticator app) is on. */
  twoFactor: boolean;
  /** Staff who must turn on two-step sign-in before their staff tools open. */
  twoFactorSetupRequired: boolean;
};

type Session = {
  user: SessionUser | null;
  loading: boolean;
  setUser: (user: SessionUser | null) => void;
  logout: () => Promise<void>;
  /** Signs out every device of this account (this one included). */
  logoutAll: () => Promise<void>;
  isAdmin: boolean;
  isReviewer: boolean;
  isOrgAdmin: boolean;
  /** Organizations this user administers (ORG_ADMIN memberships). */
  adminOrgs: { organizationId: number; organizationName: string }[];
};

const SessionContext = createContext<Session | null>(null);
const ME = ['auth', 'me'];
const LAST_USER = 'balligh:last-user';

/**
 * Asks the server who is signed in. Offline (no network at all), the last known user is used instead,
 * so the installed app still opens and a report can be written and kept for later.
 */
async function loadMe(): Promise<{ user: SessionUser | null; offline?: boolean }> {
  try {
    const res = await get<{ user: SessionUser | null }>('/auth/me');
    try {
      if (res.user) localStorage.setItem(LAST_USER, JSON.stringify(res.user));
      else localStorage.removeItem(LAST_USER);
    } catch { /* storage blocked: offline start just won't remember the user */ }
    return res;
  } catch (err) {
    if (err instanceof ApiError && err.status === 0) {
      try {
        const saved = localStorage.getItem(LAST_USER);
        if (saved) return { user: JSON.parse(saved) as SessionUser, offline: true };
      } catch { /* ignore */ }
    }
    throw err;
  }
}

export function SessionProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  const me = useQuery({
    queryKey: ME,
    queryFn: loadMe,
    staleTime: 5 * 60_000,
  });
  const user = me.data?.user ?? null;

  const setUser = useCallback((u: SessionUser | null) => {
    try { if (u) localStorage.setItem(LAST_USER, JSON.stringify(u)); else localStorage.removeItem(LAST_USER); } catch { /* ignore */ }
    qc.setQueryData(ME, { user: u });
  }, [qc]);
  /**
   * Ends the session on the server, then forgets everything about the user in this tab. The user is set
   * to null on the *same* cached query the app is watching (clearing the whole cache first left the
   * header and guards showing the old user until a reload), then every other user-specific query goes.
   */
  const forget = useCallback(async () => {
    try { localStorage.removeItem(LAST_USER); } catch { /* ignore */ }
    await qc.cancelQueries();
    qc.setQueryData(ME, { user: null });
    qc.removeQueries({ predicate: (q) => q.queryKey[0] !== ME[0] });
  }, [qc]);
  const logout = useCallback(async () => {
    try { await post('/auth/logout'); } finally { await forget(); }
  }, [forget]);
  const logoutAll = useCallback(async () => {
    await post('/auth/logout-all');
    await forget();
  }, [forget]);

  const value: Session = {
    user,
    loading: me.isLoading,
    setUser,
    logout,
    logoutAll,
    isAdmin: user?.role === 'ADMIN',
    isReviewer: !!user && (user.role === 'ADMIN' || user.memberships.length > 0),
    isOrgAdmin: !!user && user.memberships.some((m) => m.role === 'ORG_ADMIN'),
    adminOrgs: user?.memberships.filter((m) => m.role === 'ORG_ADMIN') ?? [],
  };
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession() {
  const ctx = useContext(SessionContext);
  if (!ctx) throw new Error('useSession must be used inside SessionProvider');
  return ctx;
}
