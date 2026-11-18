import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { MailCheck, Search, ShieldCheck, ShieldOff, Smartphone, Trash2, UserCheck, UserX } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router';
import { Alert, Button, Card, cx, Modal, PageHeader, TextField } from '../../components/ui';
import { ListSkeleton } from '../../components/brand';
import { del, get, patch, post } from '../../lib/api';
import { timeAgo } from '../../lib/reports';
import { dateFormat, errorText, numberFormat, t, tr } from '../../i18n';

type User = {
  id: number; name: string; email: string; phone: string | null; role: 'USER' | 'ADMIN'; status: 'ACTIVE' | 'SUSPENDED';
  emailVerifiedAt: string | null; lastLoginAt: string | null; createdAt: string; reportsCount: number; isMe: boolean; totpEnabledAt: string | null;
  memberships: { role: string; status: string; organization: { id: number; name: string } }[];
};

/** SPEC page 34: every account — search, filter by role, suspend, grant or remove system admin. */
export function AdminUsersPage() {
  const [params, setParams] = useSearchParams();
  const [search, setSearch] = useState(params.get('q') ?? '');
  const role = params.get('role') ?? '';
  const status = params.get('status') ?? '';
  const page = Number(params.get('page') ?? 1);
  const qc = useQueryClient();
  const [toDelete, setToDelete] = useState<User | null>(null);

  function update(changes: Record<string, string | null>) {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(changes)) { if (v) next.set(k, v); else next.delete(k); }
    setParams(next, { replace: true });
  }
  useEffect(() => {
    const id = setTimeout(() => update({ q: search || null, page: null }), 350);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search]);

  const qs = new URLSearchParams({ page: String(page), ...(params.get('q') ? { search: params.get('q')! } : {}), ...(role ? { role } : {}), ...(status ? { status } : {}) });
  const q = useQuery({ queryKey: ['admin', 'users', qs.toString()], queryFn: () => get<{ users: User[]; total: number; pageSize: number }>(`/admin/users?${qs}`), placeholderData: keepPreviousData });
  const resetMfa = useMutation({
    mutationFn: (id: number) => post(`/admin/users/${id}/reset-2fa`, {}),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['admin', 'users'] }),
    meta: { success: tr('أُوقف التحقق بخطوتين لهذا الحساب، وأُبلغ صاحبه بالبريد.') },
  });
  const change = useMutation({
    meta: { success: tr('حُفظ التغيير على الحساب.') },
    mutationFn: ({ id, ...body }: { id: number; role?: string; status?: string }) => patch(`/admin/users/${id}`, body),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['admin', 'users'] }),
  });
  const pages = q.data ? Math.max(1, Math.ceil(q.data.total / q.data.pageSize)) : 1;

  return (
    <>
      <PageHeader title={tr('المستخدمون')} subtitle={tr('الأدوار في المنظمات تُدار من صفحة كل منظمة؛ هنا الحساب نفسه وصلاحية مدير النظام.')} />
      <div className="mb-4 flex flex-col gap-3 sm:flex-row">
        <label className="relative block flex-1">
          <Search className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted" />
          <span className="sr-only">{tr('بحث')}</span>
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder={tr('الاسم أو البريد أو الهاتف')}
            className="h-10 w-full rounded-xl border border-line bg-surface ps-9 pe-3 text-sm focus:border-brand-500 focus:outline-none" />
        </label>
        <select aria-label={tr('الدور')} value={role} onChange={(e) => update({ role: e.target.value || null, page: null })} className="h-10 rounded-xl border border-line bg-surface px-3 text-sm">
          <option value="">{tr('كل الأدوار')}</option>
          {['USER', 'REVIEWER', 'ORG_ADMIN', 'ADMIN'].map((r) => <option key={r} value={r}>{t(`roles.${r}`)}</option>)}
        </select>
        <select aria-label={tr('الحالة')} value={status} onChange={(e) => update({ status: e.target.value || null, page: null })} className="h-10 rounded-xl border border-line bg-surface px-3 text-sm">
          <option value="">{tr('كل الحالات')}</option>
          <option value="ACTIVE">{t('common.active')}</option>
          <option value="SUSPENDED">{t('common.suspended')}</option>
        </select>
      </div>

      {change.isError && <div className="mb-4"><Alert tone="error">{errorText(change.error)}</Alert></div>}
      {q.isLoading && <ListSkeleton />}
      {q.isError && <Alert tone="error">{errorText(q.error)}</Alert>}
      {q.data && (
        <Card className={cx('overflow-hidden p-0', q.isFetching && 'opacity-70')}>
          <div className="relative overflow-x-auto">
            <table className="w-full min-w-[760px] text-sm">
              <thead className="bg-surface-2 text-xs text-muted">
                <tr>
                  <th className="px-4 py-3 text-start font-medium">{tr('المستخدم')}</th>
                  <th className="px-4 py-3 text-start font-medium">{tr('الأدوار')}</th>
                  <th className="px-4 py-3 text-start font-medium">{tr('البلاغات')}</th>
                  <th className="px-4 py-3 text-start font-medium">{tr('آخر دخول')}</th>
                  <th className="px-4 py-3"><span className="sr-only">{tr('إجراءات')}</span></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {q.data.users.map((u) => (
                  <tr key={u.id} className={cx(u.status === 'SUSPENDED' && 'bg-red-50/40 dark:bg-red-950/10')}>
                    <td className="px-4 py-3">
                      <p className="font-medium">{u.name} {u.isMe && <span className="text-xs text-brand-700">{tr('(أنت)')}</span>}</p>
                      <p className="flex items-center gap-1 text-xs text-muted" dir="ltr">
                        {u.email} {u.emailVerifiedAt && <MailCheck className="size-3.5 text-emerald-600" aria-label={tr('بريد مؤكد')} />}
                      </p>
                      <p className="text-xs text-muted">{tr('منذ')}{' '}{dateFormat.format(new Date(u.createdAt))}{u.status === 'SUSPENDED' && <b className="text-red-600">{' '}{tr('· موقوف')}</b>}</p>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap gap-1">
                        {u.role === 'ADMIN' && <span className="rounded-full bg-brand-600 px-2 py-0.5 text-xs font-semibold text-white">{t('roles.ADMIN')}</span>}
                        {u.memberships.map((m) => (
                          <span key={m.organization.id} className={cx('rounded-full bg-surface-2 px-2 py-0.5 text-xs', m.status !== 'ACTIVE' && 'line-through opacity-60')}>
                            {t(`roles.${m.role}`)} · {m.organization.name}
                          </span>
                        ))}
                        {u.role !== 'ADMIN' && !u.memberships.length && <span className="text-xs text-muted">{t('roles.USER')}</span>}
                        {u.totpEnabledAt && <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300" title={tr('التحقق بخطوتين مفعّل')}><Smartphone className="size-3" />{' '}2FA</span>}
                      </div>
                    </td>
                    <td className="px-4 py-3 tabular-nums">{numberFormat.format(u.reportsCount)}</td>
                    <td className="px-4 py-3 text-xs text-muted">{u.lastLoginAt ? timeAgo(u.lastLoginAt) : '—'}</td>
                    <td className="px-4 py-3">
                      {!u.isMe && (
                        <div className="flex justify-end gap-1">
                          {u.role === 'ADMIN'
                            ? <Button size="sm" variant="ghost" title={tr('إلغاء صلاحية مدير النظام')} onClick={() => confirm(tr('إلغاء صلاحية مدير النظام عن {0}؟', u.name)) && change.mutate({ id: u.id, role: 'USER' })}><ShieldOff className="size-4" /></Button>
                            : <Button size="sm" variant="ghost" title={tr('جعله مدير نظام')} onClick={() => confirm(tr('منح {0} صلاحية مدير النظام الكاملة؟', u.name)) && change.mutate({ id: u.id, role: 'ADMIN' })}><ShieldCheck className="size-4" /></Button>}
                          {u.status === 'ACTIVE'
                            ? <Button size="sm" variant="ghost" title={tr('إيقاف الحساب')} className="hover:text-red-600" onClick={() => confirm(tr('إيقاف حساب {0}؟ سيُسجَّل خروجه فوراً.', u.name)) && change.mutate({ id: u.id, status: 'SUSPENDED' })}><UserX className="size-4" /></Button>
                            : <Button size="sm" variant="ghost" title={tr('إعادة تفعيل')} onClick={() => change.mutate({ id: u.id, status: 'ACTIVE' })}><UserCheck className="size-4" /></Button>}
                          {u.totpEnabledAt && (
                            <Button size="sm" variant="ghost" title={tr('إعادة ضبط التحقق بخطوتين (فقد جواله)')} aria-label={tr('إعادة ضبط التحقق بخطوتين (فقد جواله)')}
                              onClick={() => confirm(tr('إيقاف التحقق بخطوتين عن {0}؟ افعل هذا فقط إن تأكدت أنه صاحب الحساب وفقد جواله. سيصله بريد بذلك.', u.name)) && resetMfa.mutate(u.id)}><Smartphone className="size-4" /></Button>
                          )}
                          {u.role !== 'ADMIN' && (
                            <Button size="sm" variant="ghost" title={tr('حذف الحساب')} aria-label={tr('حذف الحساب')} className="text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30" onClick={() => setToDelete(u)}><Trash2 className="size-4" /></Button>
                          )}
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
      {pages > 1 && (
        <nav className="mt-6 flex items-center justify-center gap-3" aria-label={tr('الصفحات')}>
          <Button variant="secondary" size="sm" disabled={page <= 1} onClick={() => update({ page: String(page - 1) })}>{tr('السابق')}</Button>
          <span className="text-sm text-ink-2">{tr('صفحة {0} من {1}', numberFormat.format(page), numberFormat.format(pages))} · {numberFormat.format(q.data!.total)}{' '}{tr('مستخدم')}</span>
          <Button variant="secondary" size="sm" disabled={page >= pages} onClick={() => update({ page: String(page + 1) })}>{tr('التالي')}</Button>
        </nav>
      )}
      {toDelete && <DeleteUserModal user={toDelete} onClose={() => setToDelete(null)} />}
    </>
  );
}

/** Deleting an account for good: the person types the email to confirm (no accidental clicks). */
function DeleteUserModal({ user, onClose }: { user: User; onClose: () => void }) {
  const qc = useQueryClient();
  const [typed, setTyped] = useState('');
  const remove = useMutation({
    mutationFn: () => del(`/admin/users/${user.id}`),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['admin', 'users'] }); onClose(); },
    meta: { success: tr('حُذف حساب {0}.', user.name) },
  });
  return (
    <Modal title={tr('حذف حساب {0}؟', user.name)} onClose={onClose}>
      <div className="space-y-4 text-sm">
        <ul className="list-disc space-y-1.5 ps-5 text-ink-2">
          <li>{tr('تُحذف بياناته الشخصية نهائياً: الاسم والبريد والهاتف والإشعارات وعضويات الجهات.')}</li>
          <li>{tr('بلاغاته ({0}) تبقى في المنصة دون اسمه، لأن الجهات قد تكون تعمل عليها.', numberFormat.format(user.reportsCount))}</li>
          <li>{tr('يخرج من كل أجهزته فوراً، ولا يمكن التراجع.')}</li>
        </ul>
        <p className="rounded-lg bg-amber-50 p-3 text-amber-900 dark:bg-amber-950/30 dark:text-amber-100">{tr('تريد منعه مؤقتاً فقط؟ استخدم «إيقاف الحساب» بدل الحذف.')}</p>
        <TextField label={tr('للتأكيد اكتب بريده:')} dir="ltr" placeholder={user.email} value={typed} onChange={(e) => setTyped(e.target.value)} />
        {remove.isError && <Alert tone="error">{errorText(remove.error)}</Alert>}
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>{t('common.cancel')}</Button>
          <Button variant="danger" loading={remove.isPending} disabled={typed.trim().toLowerCase() !== user.email.toLowerCase()} onClick={() => remove.mutate()}>
            <Trash2 className="size-4" />{' '}{tr('احذف الحساب نهائياً')}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
