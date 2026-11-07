import { useQuery, useQueryClient } from '@tanstack/react-query';
import { createContext, useCallback, useContext, type ReactNode } from 'react';
import { get, post } from '../lib/api';

export type SessionUser = {
  id: number;
  name: string;
  email: string;
  role: 'USER' | 'ADMIN';
  emailVerified: boolean;
  memberships: { organizationId: number; organizationName: string; role: 'REVIEWER' | 'ORG_ADMIN' }[];
};

type Session = {
  user: SessionUser | null;
  loading: boolean;
  setUser: (user: SessionUser | null) => void;
  logout: () => Promise<void>;
  isAdmin: boolean;
  isReviewer: boolean;
  isOrgAdmin: boolean;
  /** Organizations this user administers (ORG_ADMIN memberships). */
  adminOrgs: { organizationId: number; organizationName: string }[];
};

const SessionContext = createContext<Session | null>(null);
const ME = ['auth', 'me'];

export function SessionProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  const me = useQuery({
    queryKey: ME,
    queryFn: () => get<{ user: SessionUser | null }>('/auth/me'),
    staleTime: 5 * 60_000,
  });
  const user = me.data?.user ?? null;

  const setUser = useCallback((u: SessionUser | null) => qc.setQueryData(ME, { user: u }), [qc]);
  const logout = useCallback(async () => {
    await post('/auth/logout');
    qc.clear();
    qc.setQueryData(ME, { user: null });
  }, [qc]);

  const value: Session = {
    user,
    loading: me.isLoading,
    setUser,
    logout,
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
