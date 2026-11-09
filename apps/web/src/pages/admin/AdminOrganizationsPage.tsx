import { inviteSchema, ORG_TYPES, organizationSchema, type OrgType } from '@balligh/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Building2, Eye, EyeOff, Map, Pencil, Plus, Settings2, Users } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { z } from 'zod';
import { Alert, Button, buttonClass, Card, Checkbox, cx, Modal, PageHeader, SelectField, TextArea, TextField } from '../../components/ui';
import { ListSkeleton } from '../../components/brand';
import { useFormErrors } from '../../hooks/useFormErrors';
import { get, patch, post } from '../../lib/api';
import type { AdminOrganization } from '../../lib/admin';
import { errorText, numberFormat, t, tr } from '../../i18n';

/** SPEC page 35: all organizations — create (with a first admin), edit, suspend, open their workspace. */
export function AdminOrganizationsPage() {
  const qc = useQueryClient();
  const [editing, setEditing] = useState<AdminOrganization | 'new' | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const q = useQuery({ queryKey: ['admin', 'organizations'], queryFn: () => get<{ organizations: AdminOrganization[] }>('/admin/organizations') });
  const toggle = useMutation({
    meta: { success: tr('تم تحديث حالة المنظمة.') },
    mutationFn: (o: AdminOrganization) => patch(`/admin/organizations/${o.id}`, { status: o.status === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['admin'] }),
  });

  return (
    <>
      <PageHeader title={tr('المنظمات')} subtitle={tr('البلديات والجمعيات ولجان المخيمات التي تراجع البلاغات في مناطقها.')}
        actions={<Button onClick={() => setEditing('new')}><Plus className="size-5" />{' '}{tr('منظمة جديدة')}</Button>} />
      {notice && <div className="mb-4"><Alert tone="success">{notice}</Alert></div>}
      {toggle.isError && <div className="mb-4"><Alert tone="error">{errorText(toggle.error)}</Alert></div>}
      {q.isLoading && <ListSkeleton variant="cards" count={6} />}
      {q.isError && <Alert tone="error">{errorText(q.error)}</Alert>}

      <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
        {q.data?.organizations.map((o) => (
          <Card key={o.id} className={cx('flex flex-col', o.status === 'SUSPENDED' && 'opacity-70')}>
            <div className="flex items-start gap-3">
              <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-700 dark:bg-brand-900/40 dark:text-brand-300"><Building2 className="size-6" /></span>
              <div className="min-w-0 flex-1">
                <h2 className="font-semibold">{o.name}</h2>
                <p className="text-xs text-muted">
                  {t(`orgTypes.${o.type}`)}
                  {o.status === 'SUSPENDED' ? <b className="text-red-600">{' '}{tr('· موقوفة')}</b> : !o.isPublic && tr(' · مخفية من الدليل العام')}
                </p>
              </div>
              {o.isPublic ? <Eye className="size-4 text-muted" aria-label={tr('ظاهرة في الدليل العام')} /> : <EyeOff className="size-4 text-muted" aria-label={tr('مخفية')} />}
            </div>
            {o.description && <p className="mt-3 line-clamp-2 text-sm text-ink-2">{o.description}</p>}
            <dl className="mt-4 grid grid-cols-3 gap-2 text-center text-sm">
              <div className="rounded-lg bg-surface-2 p-2"><dt className="text-xs text-muted">{tr('أعضاء')}</dt><dd className="font-semibold">{numberFormat.format(o.membersCount)}</dd></div>
              <div className="rounded-lg bg-surface-2 p-2"><dt className="text-xs text-muted">{tr('مناطق')}</dt><dd className="font-semibold">{numberFormat.format(o.areasCount)}</dd></div>
              <div className="rounded-lg bg-surface-2 p-2"><dt className="text-xs text-muted">{tr('مفتوحة')}</dt><dd className="font-semibold">{numberFormat.format(o.openReports)}</dd></div>
            </dl>
            <p className="mt-3 text-xs text-muted">{o.admins.length ? tr('المديرون: {0}', o.admins.join(tr('، '))) : tr('لا مدير بعد — ادعُ مديراً من صفحة الأعضاء.')}</p>
            <div className="mt-auto flex flex-wrap gap-2 pt-4">
              <Link to={`/app/org/${o.id}`} className={buttonClass('secondary', 'sm')}><Settings2 className="size-4" />{' '}{tr('إدارة')}</Link>
              <Link to={`/app/org/${o.id}/members`} className={buttonClass('ghost', 'sm')} aria-label={tr('الأعضاء')}><Users className="size-4" /></Link>
              <Link to={`/app/org/${o.id}/areas`} className={buttonClass('ghost', 'sm')} aria-label={tr('المناطق')}><Map className="size-4" /></Link>
              <Button size="sm" variant="ghost" onClick={() => setEditing(o)} aria-label={tr('تعديل')}><Pencil className="size-4" /></Button>
              <Button size="sm" variant="ghost" className={cx('ms-auto', o.status === 'ACTIVE' && 'hover:text-red-600')}
                onClick={() => (o.status === 'ACTIVE' ? confirm(tr('إيقاف «{0}»؟ يفقد أعضاؤها صلاحية المراجعة وتختفي من الدليل العام.', o.name)) : true) && toggle.mutate(o)}>
                {o.status === 'ACTIVE' ? tr('إيقاف') : tr('تفعيل')}
              </Button>
            </div>
          </Card>
        ))}
      </div>

      {editing && (
        <OrgModal org={editing === 'new' ? null : editing} onClose={() => setEditing(null)}
          onSaved={(msg) => { setEditing(null); setNotice(msg); qc.invalidateQueries({ queryKey: ['admin'] }); }} />
      )}
    </>
  );
}

const createSchema = organizationSchema.extend({ adminEmail: inviteSchema.shape.email.or(z.literal('')) });

function OrgModal({ org, onClose, onSaved }: { org: AdminOrganization | null; onClose: () => void; onSaved: (message: string) => void }) {
  const errors = useFormErrors();
  const [form, setForm] = useState({
    name: org?.name ?? '', type: (org?.type ?? 'MUNICIPALITY') as OrgType, description: org?.description ?? '', email: org?.email ?? '',
    phone: org?.phone ?? '', website: org?.website ?? '', isPublic: org?.isPublic ?? true, adminEmail: '',
  });
  const save = useMutation({
    mutationFn: () => {
      const { adminEmail, ...data } = form;
      return org ? patch(`/admin/organizations/${org.id}`, data) : post<{ firstAdmin: string | null }>('/admin/organizations', { ...data, adminEmail });
    },
    onSuccess: (r) => {
      const first = (r as { firstAdmin?: string | null }).firstAdmin;
      onSaved(org ? tr('حُفظت التعديلات.') : tr('أُنشئت «{0}».{1}', form.name, first === 'added' ? tr(' أُضيف المدير مباشرة (لديه حساب).') : first === 'invited' ? tr(' أُرسلت دعوة إلى المدير.') : ''));
    },
    onError: errors.fromApi,
  });
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value });

  return (
    <Modal title={org ? tr('تعديل «{0}»', org.name) : tr('منظمة جديدة')} onClose={onClose} wide>
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); if (errors.validate(org ? organizationSchema : createSchema, form)) save.mutate(); }}>
        <div className="grid gap-4 sm:grid-cols-[2fr_1fr]">
          <TextField label={tr('الاسم')} value={form.name} onChange={set('name')} error={errors.fields.name} autoFocus />
          <SelectField label={tr('النوع')} value={form.type} onChange={set('type')}>
            {ORG_TYPES.map((ty) => <option key={ty} value={ty}>{t(`orgTypes.${ty}`)}</option>)}
          </SelectField>
        </div>
        <TextArea label={tr('الوصف')} optional value={form.description} onChange={set('description')} error={errors.fields.description} className="min-h-20" />
        <div className="grid gap-4 sm:grid-cols-3">
          <TextField label={tr('البريد')} optional type="email" dir="ltr" value={form.email} onChange={set('email')} error={errors.fields.email} />
          <TextField label={tr('الهاتف')} optional dir="ltr" value={form.phone} onChange={set('phone')} error={errors.fields.phone} />
          <TextField label={tr('الموقع الإلكتروني')} optional dir="ltr" placeholder="https://" value={form.website} onChange={set('website')} error={errors.fields.website} />
        </div>
        <Checkbox label={tr('تظهر في دليل المنظمات العام')} checked={form.isPublic} onChange={(e) => setForm({ ...form, isPublic: e.target.checked })} />
        {!org && (
          <TextField label={tr('بريد مدير المنظمة')} optional type="email" dir="ltr" value={form.adminEmail} onChange={set('adminEmail')} error={errors.fields.adminEmail}
            hint={tr('إن كان لديه حساب يصبح مديراً فوراً، وإلا تصله دعوة بالبريد.')} />
        )}
        {errors.general && <Alert tone="error">{errors.general}</Alert>}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>{t('common.cancel')}</Button>
          <Button type="submit" loading={save.isPending}>{org ? t('common.save') : t('common.create')}</Button>
        </div>
      </form>
    </Modal>
  );
}
