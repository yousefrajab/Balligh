import { organizationSchema, type ReportStatus } from '@balligh/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Inbox, Mail, Map, Pencil, Timer, Users } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { BriefingCard } from '../../components/briefing';
import { StatusBadge } from '../../components/report';
import { Alert, Button, Card, Modal, Spinner, StatTile, TextArea, TextField } from '../../components/ui';
import { useFormErrors } from '../../hooks/useFormErrors';
import { get, patch } from '../../lib/api';
import type { Category } from '../../lib/reports';
import { errorText, numberFormat, t, tr, categoryName } from '../../i18n';
import { OrgTabs, useOrgId, type OrgSummary } from './OrgTabs';

type Dashboard = OrgSummary & {
  countsByStatus: Partial<Record<ReportStatus, number>>;
  urgentOpen: number;
  pendingInvitations: number;
  avgHoursToReview: number | null;
  areas: { id: number; name: string; type: string; reportsCount: number }[];
  openByCategory: { category: Category | null; count: number }[];
  team: { userId: number; name: string; role: string; actions30d: number }[];
};

const STATUSES: ReportStatus[] = ['NEW', 'UNDER_REVIEW', 'VERIFIED', 'IN_PROGRESS', 'CLOSED', 'REJECTED', 'DUPLICATE'];

/** SPEC page 29: the organization at a glance — workload, team activity, areas, open problems by type. */
export function OrgDashboardPage() {
  const orgId = useOrgId();
  const q = useQuery({ queryKey: ['org', orgId, 'dashboard'], queryFn: () => get<Dashboard>(`/org/${orgId}`) });
  const [editing, setEditing] = useState(false);

  if (q.isLoading) return <><OrgTabs /><Spinner /></>;
  if (q.isError) return <><OrgTabs /><Alert tone="error">{errorText(q.error)}</Alert></>;
  const d = q.data!;
  const c = d.countsByStatus;
  const waiting = (c.NEW ?? 0) + (c.UNDER_REVIEW ?? 0);
  const total = Object.values(c).reduce((a, b) => a + (b ?? 0), 0);
  const maxCat = Math.max(1, ...d.openByCategory.map((x) => x.count));
  const maxActions = Math.max(1, ...d.team.map((x) => x.actions30d));

  return (
    <>
      <OrgTabs />
      <div className="grid grid-cols-2 gap-3 sm:gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatTile Icon={Inbox} label={tr('بانتظار المراجعة')} value={waiting} to="/app/review" />
        <StatTile Icon={AlertTriangle} label={tr('عالية أو عاجلة')} value={d.urgentOpen} tone="red" to="/app/review" />
        <StatTile Icon={Timer} label={tr('متوسط زمن المراجعة')} value={d.avgHoursToReview === null ? null : tr('{0} س', numberFormat.format(d.avgHoursToReview))} tone="amber" hint={tr('آخر 30 يوماً')} />
        <StatTile Icon={Users} label={tr('أعضاء نشطون')} value={d.team.length} tone="violet" to={`/app/org/${orgId}/members`}
          hint={d.pendingInvitations ? tr('{0} دعوة معلّقة', numberFormat.format(d.pendingInvitations)) : undefined} />
      </div>

      <div className="mt-6"><BriefingCard endpoint={`/org/${orgId}/briefing`} /></div>

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <Card>
          <h2 className="mb-4 text-lg font-semibold">{tr('البلاغات حسب الحالة (')}{numberFormat.format(total)})</h2>
          <ul className="space-y-2.5">
            {STATUSES.map((s) => (
              <li key={s} className="flex items-center gap-3">
                <span className="w-28"><StatusBadge status={s} /></span>
                <Bar value={c[s] ?? 0} max={total} color="var(--color-brand-500)" />
                <span className="w-10 text-end text-sm tabular-nums">{numberFormat.format(c[s] ?? 0)}</span>
              </li>
            ))}
          </ul>
        </Card>

        <Card>
          <h2 className="mb-4 text-lg font-semibold">{tr('المشكلات المفتوحة حسب النوع')}</h2>
          {d.openByCategory.length === 0 ? <p className="text-sm text-muted">{tr('لا توجد مشكلات مفتوحة.')}</p> : (
            <ul className="space-y-2.5">
              {d.openByCategory.map((x) => (
                <li key={x.category?.code ?? 'none'} className="flex items-center gap-3 text-sm">
                  <span className="w-36 truncate">{categoryName(x.category) ?? tr('بانتظار التصنيف')}</span>
                  <Bar value={x.count} max={maxCat} color={x.category?.color ?? '#94a3b8'} />
                  <span className="w-10 text-end tabular-nums">{numberFormat.format(x.count)}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card>
          <h2 className="mb-1 text-lg font-semibold">{tr('نشاط الفريق')}</h2>
          <p className="mb-4 text-sm text-muted">{tr('إجراءات المراجعة خلال آخر 30 يوماً.')}</p>
          <ul className="space-y-2.5">
            {d.team.map((m) => (
              <li key={m.userId} className="flex items-center gap-3 text-sm">
                <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-brand-100 font-semibold text-brand-800 dark:bg-brand-900/50 dark:text-brand-200">{m.name.charAt(0)}</span>
                <span className="w-32 min-w-0"><span className="block truncate font-medium">{m.name}</span><span className="text-xs text-muted">{t(`roles.${m.role}`)}</span></span>
                <Bar value={m.actions30d} max={maxActions} color="#8b5cf6" />
                <span className="w-10 text-end tabular-nums">{numberFormat.format(m.actions30d)}</span>
              </li>
            ))}
          </ul>
        </Card>

        <Card>
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-lg font-semibold">{tr('المناطق (')}{numberFormat.format(d.areas.length)})</h2>
            <Link to={`/app/org/${orgId}/areas`} className="text-sm font-medium text-brand-700 dark:text-brand-300">{tr('إدارة المناطق')}</Link>
          </div>
          {d.areas.length === 0 ? (
            <p className="text-sm text-muted">{tr('لم تُرسم مناطق بعد. تصل البلاغات إلى منظمتك من داخل مناطقها فقط.')}</p>
          ) : (
            <ul className="divide-y divide-line text-sm">
              {d.areas.map((a) => (
                <li key={a.id} className="flex items-center justify-between py-2">
                  <span className="inline-flex items-center gap-2"><Map className="size-4 text-muted" /> {a.name} <span className="text-xs text-muted">{t(`areaTypes.${a.type}`)}</span></span>
                  <span className="tabular-nums text-muted">{tr('{0} بلاغ', numberFormat.format(a.reportsCount))}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <Card className="mt-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold">{tr('بيانات المنظمة')}</h2>
            <p className="mt-1 max-w-2xl text-sm text-ink-2">{d.organization.description ?? tr('لا يوجد وصف.')}</p>
            <p className="mt-2 flex flex-wrap gap-4 text-sm text-muted">
              {d.organization.email && <span className="inline-flex items-center gap-1"><Mail className="size-4" /> <span dir="ltr">{d.organization.email}</span></span>}
              {d.organization.phone && <span dir="ltr">{d.organization.phone}</span>}
              {d.organization.website && <a href={d.organization.website} target="_blank" rel="noreferrer" className="text-brand-700 hover:underline" dir="ltr">{d.organization.website}</a>}
            </p>
          </div>
          <Button size="sm" variant="secondary" onClick={() => setEditing(true)}><Pencil className="size-4" /> {t('common.edit')}</Button>
        </div>
      </Card>
      {editing && <EditOrgModal org={d.organization} onClose={() => setEditing(false)} />}
    </>
  );
}

function Bar({ value, max, color }: { value: number; max: number; color: string }) {
  return (
    <span className="h-2 flex-1 overflow-hidden rounded-full bg-surface-2">
      <span className="block h-full rounded-full" style={{ width: `${max ? (value / max) * 100 : 0}%`, background: color }} />
    </span>
  );
}

const editSchema = organizationSchema.omit({ isPublic: true, type: true });

function EditOrgModal({ org, onClose }: { org: Dashboard['organization']; onClose: () => void }) {
  const orgId = useOrgId();
  const qc = useQueryClient();
  const errors = useFormErrors();
  const [form, setForm] = useState({ name: org.name, description: org.description ?? '', email: org.email ?? '', phone: org.phone ?? '', website: org.website ?? '' });
  const save = useMutation({
    meta: { success: tr('حُفظت بيانات المنظمة.') },
    mutationFn: () => patch(`/org/${orgId}`, form),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['org', orgId] }); onClose(); },
    onError: errors.fromApi,
  });
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value });
  return (
    <Modal title={tr('تعديل بيانات المنظمة')} onClose={onClose} wide>
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); if (errors.validate(editSchema, form)) save.mutate(); }}>
        <TextField label={tr('الاسم')} value={form.name} onChange={set('name')} error={errors.fields.name} />
        <TextArea label={tr('الوصف')} optional value={form.description} onChange={set('description')} error={errors.fields.description} />
        <div className="grid gap-4 sm:grid-cols-3">
          <TextField label={tr('البريد')} optional type="email" dir="ltr" value={form.email} onChange={set('email')} error={errors.fields.email} />
          <TextField label={tr('الهاتف')} optional dir="ltr" value={form.phone} onChange={set('phone')} error={errors.fields.phone} />
          <TextField label={tr('الموقع الإلكتروني')} optional dir="ltr" placeholder="https://" value={form.website} onChange={set('website')} error={errors.fields.website} />
        </div>
        {errors.general && <Alert tone="error">{errors.general}</Alert>}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>{t('common.cancel')}</Button>
          <Button type="submit" loading={save.isPending}>{t('common.save')}</Button>
        </div>
      </form>
    </Modal>
  );
}
