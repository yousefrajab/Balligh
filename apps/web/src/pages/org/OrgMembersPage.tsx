import { inviteSchema, ORG_ROLES, type OrgRole } from '@balligh/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Ban, CheckCircle2, Clock, MailPlus, Trash2, UserCheck, UserMinus } from 'lucide-react';
import { useState } from 'react';
import { Alert, Button, Card, cx, Modal, SelectField, TextField } from '../../components/ui';
import { ListSkeleton } from '../../components/brand';
import { useFormErrors } from '../../hooks/useFormErrors';
import { del, get, patch, post } from '../../lib/api';
import { timeAgo } from '../../lib/reports';
import { dateFormat, errorText, t, tr } from '../../i18n';
import { OrgTabs, useOrgId } from './OrgTabs';

type Member = {
  id: number; role: OrgRole; status: 'ACTIVE' | 'SUSPENDED'; joinedAt: string; isMe: boolean;
  user: { id: number; name: string; email: string; phone: string | null; lastLoginAt: string | null; status: string };
};
type Invitation = { id: number; email: string; role: OrgRole; expiresAt: string; createdAt: string; invitedBy: string | null; expired: boolean };

/** SPEC page 30: members (role, suspend, remove) and invitations. */
export function OrgMembersPage() {
  const orgId = useOrgId();
  const qc = useQueryClient();
  const [inviting, setInviting] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const q = useQuery({ queryKey: ['org', orgId, 'members'], queryFn: () => get<{ members: Member[]; invitations: Invitation[] }>(`/org/${orgId}/members`) });
  const refresh = () => qc.invalidateQueries({ queryKey: ['org', orgId] });

  const update = useMutation({
    meta: { success: tr('حُدّث العضو.') },
    mutationFn: ({ id, ...body }: { id: number; role?: OrgRole; status?: string }) => patch(`/org/${orgId}/members/${id}`, body),
    onSuccess: refresh,
  });
  const remove = useMutation({ meta: { success: tr('أُزيل العضو من المنظمة.') }, mutationFn: (id: number) => del(`/org/${orgId}/members/${id}`), onSuccess: refresh });
  const revoke = useMutation({ meta: { success: tr('أُلغيت الدعوة.') }, mutationFn: (id: number) => del(`/org/${orgId}/invitations/${id}`), onSuccess: refresh });
  const failure = update.error ?? remove.error ?? revoke.error;

  return (
    <>
      <OrgTabs />
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <p className="text-ink-2">{tr('المراجعون يراجعون بلاغات مناطق المنظمة. المديرون يديرون الأعضاء والمناطق أيضاً.')}</p>
        <Button onClick={() => setInviting(true)}><MailPlus className="size-5" />{' '}{tr('دعوة عضو')}</Button>
      </div>
      {notice && <div className="mb-4"><Alert tone="success">{notice}</Alert></div>}
      {failure && <div className="mb-4"><Alert tone="error">{errorText(failure)}</Alert></div>}
      {q.isLoading && <ListSkeleton />}
      {q.isError && <Alert tone="error">{errorText(q.error)}</Alert>}

      {q.data && (
        <Card className="overflow-hidden p-0">
          <div className="relative overflow-x-auto">
            <table className="w-full min-w-[640px] text-sm">
              <thead className="bg-surface-2 text-start text-xs text-muted">
                <tr>
                  <th className="px-4 py-3 text-start font-medium">{tr('العضو')}</th>
                  <th className="px-4 py-3 text-start font-medium">{tr('الدور')}</th>
                  <th className="px-4 py-3 text-start font-medium">{tr('الحالة')}</th>
                  <th className="px-4 py-3 text-start font-medium">{tr('آخر دخول')}</th>
                  <th className="px-4 py-3"><span className="sr-only">{tr('إجراءات')}</span></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {q.data.members.map((m) => (
                  <tr key={m.id} className={cx(m.status === 'SUSPENDED' && 'opacity-60')}>
                    <td className="px-4 py-3">
                      <p className="font-medium">{m.user.name} {m.isMe && <span className="text-xs text-brand-700 dark:text-brand-300">{tr('(أنت)')}</span>}</p>
                      <p className="text-xs text-muted" dir="ltr">{m.user.email}</p>
                    </td>
                    <td className="px-4 py-3">
                      <select aria-label={tr('دور {0}', m.user.name)} value={m.role} disabled={m.isMe || update.isPending}
                        onChange={(e) => update.mutate({ id: m.id, role: e.target.value as OrgRole })}
                        className="h-9 rounded-lg border border-line bg-surface px-2 text-sm disabled:opacity-70">
                        {ORG_ROLES.map((r) => <option key={r} value={r}>{t(`roles.${r}`)}</option>)}
                      </select>
                    </td>
                    <td className="px-4 py-3">
                      <span className={cx('inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold',
                        m.status === 'ACTIVE' ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-200' : 'bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-200')}>
                        {m.status === 'ACTIVE' ? t('common.active') : t('common.suspended')}
                      </span>
                      <p className="mt-0.5 text-xs text-muted">{tr('منذ')}{' '}{dateFormat.format(new Date(m.joinedAt))}</p>
                    </td>
                    <td className="px-4 py-3 text-xs text-muted">{m.user.lastLoginAt ? timeAgo(m.user.lastLoginAt) : tr('لم يدخل بعد')}</td>
                    <td className="px-4 py-3">
                      {!m.isMe && (
                        <div className="flex justify-end gap-1">
                          {m.status === 'ACTIVE'
                            ? <IconAction label={tr('إيقاف')} Icon={UserMinus} onClick={() => update.mutate({ id: m.id, status: 'SUSPENDED' })} />
                            : <IconAction label={tr('إعادة تفعيل')} Icon={UserCheck} onClick={() => update.mutate({ id: m.id, status: 'ACTIVE' })} />}
                          <IconAction label={tr('إزالة من المنظمة')} Icon={Trash2} danger onClick={() => {
                            if (confirm(tr('إزالة {0} من المنظمة؟ يبقى سجل إجراءاته محفوظاً.', m.user.name))) remove.mutate(m.id);
                          }} />
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {!!q.data?.invitations.length && (
        <Card className="mt-6">
          <h2 className="mb-3 text-lg font-semibold">{tr('دعوات لم تُقبل بعد')}</h2>
          <ul className="divide-y divide-line text-sm">
            {q.data.invitations.map((i) => (
              <li key={i.id} className="flex flex-wrap items-center gap-3 py-2.5">
                <span className="font-medium" dir="ltr">{i.email}</span>
                <span className="text-muted">{t(`roles.${i.role}`)}</span>
                <span className={cx('inline-flex items-center gap-1 text-xs', i.expired ? 'text-red-600' : 'text-muted')}>
                  <Clock className="size-3.5" /> {i.expired ? tr('انتهت صلاحيتها') : tr('تنتهي {0}', timeAgo(i.expiresAt))}
                </span>
                {i.invitedBy && <span className="text-xs text-muted">{tr('من')}{' '}{i.invitedBy}</span>}
                <Button size="sm" variant="ghost" className="ms-auto" onClick={() => revoke.mutate(i.id)}><Ban className="size-4" />{' '}{tr('إلغاء')}</Button>
              </li>
            ))}
          </ul>
        </Card>
      )}

      {inviting && <InviteModal onClose={() => setInviting(false)} onDone={(msg) => { setInviting(false); setNotice(msg); refresh(); }} />}
    </>
  );
}

function IconAction({ label, Icon, onClick, danger }: { label: string; Icon: typeof Trash2; onClick: () => void; danger?: boolean }) {
  return (
    <button type="button" onClick={onClick} title={label} aria-label={label}
      className={cx('flex size-9 items-center justify-center rounded-lg text-ink-2 hover:bg-surface-2', danger ? 'hover:text-red-600' : 'hover:text-ink')}>
      <Icon className="size-[18px]" />
    </button>
  );
}

function InviteModal({ onClose, onDone }: { onClose: () => void; onDone: (message: string) => void }) {
  const orgId = useOrgId();
  const errors = useFormErrors();
  const [form, setForm] = useState<{ email: string; role: OrgRole }>({ email: '', role: 'REVIEWER' });
  const invite = useMutation({
    mutationFn: () => post<{ added: boolean }>(`/org/${orgId}/invitations`, form),
    onSuccess: (r) => onDone(r.added
      ? tr('أُضيف {0} إلى المنظمة مباشرة (لديه حساب)، ووصله إشعار.', form.email)
      : tr('أُرسلت دعوة إلى {0}. الرابط صالح 7 أيام.', form.email)),
    onError: errors.fromApi,
  });
  return (
    <Modal title={tr('دعوة عضو')} onClose={onClose}>
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); if (errors.validate(inviteSchema, form)) invite.mutate(); }}>
        <TextField label={tr('البريد الإلكتروني')} type="email" dir="ltr" autoFocus value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} error={errors.fields.email}
          hint={tr('إن كان لديه حساب يُضاف فوراً، وإلا تصله دعوة بالبريد.')} />
        <SelectField label={tr('الدور')} value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value as OrgRole })}>
          <option value="REVIEWER">{tr('مراجع: يراجع البلاغات ويوثّقها')}</option>
          <option value="ORG_ADMIN">{tr('مدير منظمة: كل ما سبق + الأعضاء والمناطق')}</option>
        </SelectField>
        {errors.general && <Alert tone="error">{errors.general}</Alert>}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>{t('common.cancel')}</Button>
          <Button type="submit" loading={invite.isPending}><CheckCircle2 className="size-4" />{' '}{tr('إرسال')}</Button>
        </div>
      </form>
    </Modal>
  );
}
