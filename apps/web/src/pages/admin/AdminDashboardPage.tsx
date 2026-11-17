import type { ReportStatus } from '@balligh/shared';
import { useQuery } from '@tanstack/react-query';
import { Bot, Building2, Copy, FileText, Inbox, MapPinOff, Users } from 'lucide-react';
import { Link } from 'react-router';
import type { Analytics } from '../../components/analytics';
import { BarList, DonutChart, LineChart, Sparkline } from '../../components/charts';
import { BriefingCard } from '../../components/briefing';
import { Alert, Card, PageHeader, Spinner, StatTile } from '../../components/ui';
import { get } from '../../lib/api';
import { auditLabel, type AdminStats } from '../../lib/admin';
import { STATUS_HEX, timeAgo } from '../../lib/reports';
import { categoryName, errorText, numberFormat, t, tr } from '../../i18n';

const STATUSES: ReportStatus[] = ['NEW', 'UNDER_REVIEW', 'VERIFIED', 'IN_PROGRESS', 'CLOSED', 'REJECTED', 'DUPLICATE'];

/** SPEC page 33: the whole platform at a glance, and what needs an admin's attention. */
export function AdminDashboardPage() {
  const q = useQuery({ queryKey: ['admin', 'stats'], queryFn: () => get<AdminStats>('/admin/stats') });
  // The last 12 weeks (weekly points: steadier than days), for the trend and the breakdowns (same numbers as the analytics page).
  const month = useQuery({ queryKey: ['admin', 'analytics', 'dashboard'], queryFn: () => get<Analytics>('/admin/analytics?from=' + new Date(Date.now() - 83 * 86_400_000).toISOString().slice(0, 10)) });
  if (q.isLoading) return <Spinner />;
  if (q.isError) return <Alert tone="error">{errorText(q.error)}</Alert>;
  const s = q.data!;
  const total = Object.values(s.countsByStatus).reduce((a, b) => a + (b ?? 0), 0);

  return (
    <>
      <PageHeader title={tr('لوحة النظام')} subtitle={tr('نظرة عامة على المنصة وما يحتاج متابعتك.')} />
      <div className="grid grid-cols-2 gap-3 sm:gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatTile Icon={FileText} label={tr('كل البلاغات')} value={total} to="/app/admin/reports" hint={tr('{0} اليوم · {1} هذا الأسبوع', numberFormat.format(s.reportsToday), numberFormat.format(s.reportsWeek))}
          trend={month.data ? <Sparkline values={month.data.series.map((p) => p.received)} /> : undefined} />
        <StatTile Icon={Users} label={tr('المستخدمون')} value={s.users} to="/app/admin/users" tone="violet" hint={tr('{0} جديد هذا الأسبوع', numberFormat.format(s.newUsers))} />
        <StatTile Icon={Building2} label={tr('منظمات نشطة')} value={s.organizations} to="/app/admin/organizations" tone="emerald" />
        <StatTile Icon={Bot} label={tr('فشل التحليل الآلي')} tone={s.aiFailureRate && s.aiFailureRate > 10 ? 'red' : 'amber'}
          value={s.aiFailureRate === null ? null : `${numberFormat.format(s.aiFailureRate)}%`}
          hint={s.aiMode === 'live' ? tr('Gemini مفعّل · آخر 7 أيام') : tr('وضع تجريبي (بلا Gemini)')} />
      </div>

      {month.data && (
        <div className="mt-6 grid gap-6 xl:grid-cols-[1.6fr_1fr]">
          <Card>
            <LineChart title={tr('آخر 12 أسبوعاً: الوارد مقابل ما رُوجع')} bucket={month.data.range.bucket} data={month.data.series}
              series={[{ key: 'received', label: tr('وصلت'), color: 'var(--chart-1)' }, { key: 'reviewed', label: tr('رُوجعت'), color: 'var(--chart-2)' }]} />
          </Card>
          <Card>
            <BarList title={tr('أكثر الأنواع في آخر 12 أسبوعاً')} max={6}
              rows={month.data.byCategory.map((c) => ({ key: c.code, label: categoryName(c), marker: c.color, value: c.count }))} />
          </Card>
        </div>
      )}

      <div className="mt-6"><BriefingCard endpoint="/admin/briefing" reviewBase="/app/admin/reports" /></div>

      <h2 className="mt-8 mb-3 text-lg font-semibold">{tr('يحتاج متابعة')}</h2>
      <div className="grid grid-cols-2 gap-3 sm:gap-4 sm:grid-cols-3">
        <StatTile Icon={MapPinOff} label={tr('بلاغات مفتوحة خارج كل المناطق')} value={s.unassignedOpen} tone={s.unassignedOpen ? 'red' : 'emerald'} to="/app/admin/organizations"
          hint={tr('لا تتبع أي منظمة؛ ارسم مناطق تغطيها')} />
        <StatTile Icon={Copy} label={tr('أزواج مكررة بانتظار قرار')} value={s.pendingDuplicates} tone="amber" to="/app/review/duplicates" />
        <StatTile Icon={Inbox} label={tr('رسائل تواصل غير مقروءة')} value={s.unreadMessages} tone="brand" to="/app/admin/messages" />
      </div>

      <div className="mt-8 grid gap-6 lg:grid-cols-2">
        <Card>
          <DonutChart title={tr('البلاغات حسب الحالة')} centerLabel={tr('بلاغ')}
            slices={STATUSES.map((st) => ({ key: st, label: t(`status.${st}`), value: s.countsByStatus[st] ?? 0, color: STATUS_HEX[st] }))} />
        </Card>
        <Card>
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-lg font-semibold">{tr('آخر العمليات')}</h2>
            <Link to="/app/admin/audit" className="text-sm font-medium text-brand-700 dark:text-brand-300">{tr('السجل الكامل')}</Link>
          </div>
          <ul className="divide-y divide-line text-sm">
            {s.recentActivity.map((a) => (
              <li key={a.id} className="flex items-center justify-between gap-3 py-2">
                <span className="min-w-0 truncate"><b className="font-medium">{a.by ?? tr('النظام')}</b> · {auditLabel(a.action)}{a.entityId ? ` #${a.entityId}` : ''}</span>
                <span className="shrink-0 text-xs text-muted">{timeAgo(a.createdAt)}</span>
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </>
  );
}
