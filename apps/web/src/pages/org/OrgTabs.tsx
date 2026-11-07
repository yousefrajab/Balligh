import { useQuery } from '@tanstack/react-query';
import { BarChart3, LayoutDashboard, Map, Users } from 'lucide-react';
import { NavLink, useNavigate, useParams } from 'react-router';
import { useSession } from '../../auth/session';
import { cx } from '../../components/ui';
import { get } from '../../lib/api';
import { t } from '../../i18n';

export type OrgSummary = { organization: { id: number; name: string; type: string; status: string; description: string | null; email: string | null; phone: string | null; website: string | null } };

export const useOrgId = () => Number(useParams().orgId);

/** Header shared by the organization pages: name, type, tabs, and a switcher for admins of several organizations. */
export function OrgTabs({ subtitle }: { subtitle?: string }) {
  const orgId = useOrgId();
  const session = useSession();
  const navigate = useNavigate();
  const q = useQuery({ queryKey: ['org', orgId, 'dashboard'], queryFn: () => get<OrgSummary>(`/org/${orgId}`) });
  const org = q.data?.organization;
  const tabs = [
    { to: `/app/org/${orgId}`, label: 'لوحة المنظمة', Icon: LayoutDashboard },
    { to: `/app/org/${orgId}/members`, label: 'الأعضاء', Icon: Users },
    { to: `/app/org/${orgId}/areas`, label: 'المناطق', Icon: Map },
  ];
  return (
    <div className="mb-6">
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-sm font-medium text-brand-700 dark:text-brand-300">{org ? t(`orgTypes.${org.type}`) : '…'}{org?.status === 'SUSPENDED' && ' · موقوفة'}</p>
          <h1 className="text-2xl font-bold sm:text-3xl">{org?.name ?? '…'}</h1>
          {subtitle && <p className="mt-1 text-ink-2">{subtitle}</p>}
        </div>
        {session.adminOrgs.length > 1 && (
          <select aria-label="المنظمة" value={orgId} onChange={(e) => navigate(`/app/org/${e.target.value}`)} className="h-10 rounded-xl border border-line bg-surface px-3 text-sm">
            {session.adminOrgs.map((o) => <option key={o.organizationId} value={o.organizationId}>{o.organizationName}</option>)}
          </select>
        )}
      </div>
      <nav className="flex gap-1 overflow-x-auto border-b border-line" aria-label="أقسام المنظمة">
        {tabs.map(({ to, label, Icon }) => (
          <NavLink key={to} to={to} end className={({ isActive }) => cx('inline-flex shrink-0 items-center gap-2 border-b-2 px-4 py-2.5 text-sm font-medium',
            isActive ? 'border-brand-600 text-brand-700 dark:text-brand-300' : 'border-transparent text-ink-2 hover:text-ink')}>
            <Icon className="size-4" /> {label}
          </NavLink>
        ))}
        <span className="inline-flex shrink-0 cursor-not-allowed items-center gap-2 px-4 py-2.5 text-sm text-muted" title="المرحلة 5">
          <BarChart3 className="size-4" /> التقارير <span className="rounded-full bg-surface-2 px-2 text-[11px]">{t('common.soon')}</span>
        </span>
      </nav>
    </div>
  );
}
