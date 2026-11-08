import type { ReportStatus } from '@balligh/shared';
import { useQuery } from '@tanstack/react-query';
import { Bot, Building2, Copy, FileText, Inbox, MapPinOff, Users } from 'lucide-react';
import { Link } from 'react-router';
import { StatusBadge } from '../../components/report';
import { BriefingCard } from '../../components/briefing';
import { Alert, Card, PageHeader, Spinner, StatTile } from '../../components/ui';
import { get } from '../../lib/api';
import { auditLabel, type AdminStats } from '../../lib/admin';
import { timeAgo } from '../../lib/reports';
import { errorText, numberFormat } from '../../i18n';

const STATUSES: ReportStatus[] = ['NEW', 'UNDER_REVIEW', 'VERIFIED', 'IN_PROGRESS', 'CLOSED', 'REJECTED', 'DUPLICATE'];

/** SPEC page 33: the whole platform at a glance, and what needs an admin's attention. */
export function AdminDashboardPage() {
  const q = useQuery({ queryKey: ['admin', 'stats'], queryFn: () => get<AdminStats>('/admin/stats') });
  if (q.isLoading) return <Spinner />;
  if (q.isError) return <Alert tone="error">{errorText(q.error)}</Alert>;
  const s = q.data!;
  const total = Object.values(s.countsByStatus).reduce((a, b) => a + (b ?? 0), 0);

  return (
    <>
      <PageHeader title="لوحة النظام" subtitle="نظرة عامة على المنصة وما يحتاج متابعتك." />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatTile Icon={FileText} label="كل البلاغات" value={total} to="/app/admin/reports" hint={`${numberFormat.format(s.reportsToday)} اليوم · ${numberFormat.format(s.reportsWeek)} هذا الأسبوع`} />
        <StatTile Icon={Users} label="المستخدمون" value={s.users} to="/app/admin/users" tone="violet" hint={`${numberFormat.format(s.newUsers)} جديد هذا الأسبوع`} />
        <StatTile Icon={Building2} label="منظمات نشطة" value={s.organizations} to="/app/admin/organizations" tone="emerald" />
        <StatTile Icon={Bot} label="فشل التحليل الآلي" tone={s.aiFailureRate && s.aiFailureRate > 10 ? 'red' : 'amber'}
          value={s.aiFailureRate === null ? null : `${numberFormat.format(s.aiFailureRate)}%`}
          hint={s.aiMode === 'live' ? 'Gemini مفعّل · آخر 7 أيام' : 'وضع تجريبي (بلا Gemini)'} />
      </div>

      <div className="mt-6"><BriefingCard endpoint="/admin/briefing" reviewBase="/app/admin/reports" /></div>

      <h2 className="mt-8 mb-3 text-lg font-semibold">يحتاج متابعة</h2>
      <div className="grid gap-4 sm:grid-cols-3">
        <StatTile Icon={MapPinOff} label="بلاغات مفتوحة خارج كل المناطق" value={s.unassignedOpen} tone={s.unassignedOpen ? 'red' : 'emerald'} to="/app/admin/organizations"
          hint="لا تتبع أي منظمة؛ ارسم مناطق تغطيها" />
        <StatTile Icon={Copy} label="أزواج مكررة بانتظار قرار" value={s.pendingDuplicates} tone="amber" to="/app/review/duplicates" />
        <StatTile Icon={Inbox} label="رسائل تواصل غير مقروءة" value={s.unreadMessages} tone="brand" to="/app/admin/messages" />
      </div>

      <div className="mt-8 grid gap-6 lg:grid-cols-2">
        <Card>
          <h2 className="mb-4 text-lg font-semibold">البلاغات حسب الحالة</h2>
          <ul className="space-y-2.5">
            {STATUSES.map((st) => (
              <li key={st} className="flex items-center gap-3">
                <span className="w-28"><StatusBadge status={st} /></span>
                <span className="h-2 flex-1 overflow-hidden rounded-full bg-surface-2">
                  <span className="block h-full rounded-full bg-brand-500" style={{ width: `${total ? ((s.countsByStatus[st] ?? 0) / total) * 100 : 0}%` }} />
                </span>
                <span className="w-10 text-end text-sm tabular-nums">{numberFormat.format(s.countsByStatus[st] ?? 0)}</span>
              </li>
            ))}
          </ul>
        </Card>
        <Card>
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-lg font-semibold">آخر العمليات</h2>
            <Link to="/app/admin/audit" className="text-sm font-medium text-brand-700 dark:text-brand-300">السجل الكامل</Link>
          </div>
          <ul className="divide-y divide-line text-sm">
            {s.recentActivity.map((a) => (
              <li key={a.id} className="flex items-center justify-between gap-3 py-2">
                <span className="min-w-0 truncate"><b className="font-medium">{a.by ?? 'النظام'}</b> · {auditLabel(a.action)}{a.entityId ? ` #${a.entityId}` : ''}</span>
                <span className="shrink-0 text-xs text-muted">{timeAgo(a.createdAt)}</span>
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </>
  );
}
