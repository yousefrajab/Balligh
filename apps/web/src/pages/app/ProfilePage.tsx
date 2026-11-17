import { changePasswordSchema, updateProfileSchema } from '@balligh/shared';
import { useMutation } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { useSession, type SessionUser } from '../../auth/session';
import { DeleteAccountCard, NotificationPrefsCard, SessionsCard } from './profile/AccountSettings';
import { ChannelsCard } from './profile/ChannelsCard';
import { TwoFactorCard } from './profile/TwoFactorCard';
import { EmailControl, LinkedAccountsCard, SetPasswordForm } from './profile/AccountSecurity';
import { Alert, Button, Card, PageHeader, PasswordField, TextField } from '../../components/ui';
import { useFormErrors } from '../../hooks/useFormErrors';
import { patch, post } from '../../lib/api';
import { t, tr } from '../../i18n';

export function ProfilePage() {
  const { user } = useSession();
  return (
    <>
      <PageHeader title={t('profile.title')} subtitle={t('profile.subtitle')} />
      <div className="grid gap-6 lg:grid-cols-2">
        <DetailsForm />
        {user!.hasPassword ? <PasswordForm /> : <SetPasswordForm />}
      </div>
      <TwoFactorCard />
      <LinkedAccountsCard />
      <ChannelsCard />
      <NotificationPrefsCard />
      <Card className="mt-6">
        <h2 className="mb-3 text-lg font-semibold">{t('profile.memberships')}</h2>
        {user!.memberships.length === 0 ? (
          <p className="text-ink-2">{t('profile.noMemberships')}</p>
        ) : (
          <ul className="divide-y divide-line">
            {user!.memberships.map((m) => (
              <li key={m.organizationId} className="flex justify-between py-3">
                <span className="font-medium">{m.organizationName}</span>
                <span className="text-brand-700 dark:text-brand-300">{t(`roles.${m.role}`)}</span>
              </li>
            ))}
          </ul>
        )}
      </Card>
      <SessionsCard />
      <DeleteAccountCard />
    </>
  );
}

function DetailsForm() {
  const { user, setUser } = useSession();
  const [form, setForm] = useState({ name: user!.name, phone: user!.phone ?? '' });
  const errors = useFormErrors();
  const save = useMutation({
    meta: { success: tr('حُفظت بياناتك.') },
    mutationFn: () => patch<{ user: SessionUser }>('/auth/profile', form),
    onSuccess: ({ user: u }) => setUser(u),
    onError: errors.fromApi,
  });

  function submit(e: FormEvent) {
    e.preventDefault();
    if (errors.validate(updateProfileSchema, form)) save.mutate();
  }

  return (
    <Card>
      <h2 className="mb-4 text-lg font-semibold">{t('profile.details')}</h2>
      <form onSubmit={submit} noValidate className="space-y-4">
        {errors.general && <Alert tone="error">{errors.general}</Alert>}
        <TextField label={t('auth.name')} value={form.name} error={errors.fields.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
        <EmailControl />
        <TextField label={t('auth.phone')} type="tel" dir="ltr" optional value={form.phone} error={errors.fields.phone}
          onChange={(e) => setForm({ ...form, phone: e.target.value })} />
        <Button type="submit" loading={save.isPending}>{t('common.save')}</Button>
      </form>
    </Card>
  );
}

function PasswordForm() {
  const empty = { currentPassword: '', newPassword: '' };
  const [form, setForm] = useState(empty);
  const errors = useFormErrors();
  const change = useMutation({
    meta: { success: tr('تغيّرت كلمة المرور. خرجت الأجهزة الأخرى من حسابك.') },
    mutationFn: () => post('/auth/change-password', form),
    onSuccess: () => setForm(empty),
    onError: errors.fromApi,
  });

  function submit(e: FormEvent) {
    e.preventDefault();
    if (errors.validate(changePasswordSchema, form)) change.mutate();
  }

  return (
    <Card>
      <h2 className="mb-4 text-lg font-semibold">{t('profile.passwordTitle')}</h2>
      <form onSubmit={submit} noValidate className="space-y-4">
        {errors.general && <Alert tone="error">{errors.general}</Alert>}
        <PasswordField label={t('profile.currentPassword')} autoComplete="current-password" value={form.currentPassword}
          error={errors.fields.currentPassword} onChange={(e) => setForm({ ...form, currentPassword: e.target.value })} />
        <PasswordField label={t('auth.newPassword')} autoComplete="new-password" hint={t('auth.passwordHint')} value={form.newPassword}
          error={errors.fields.newPassword} onChange={(e) => setForm({ ...form, newPassword: e.target.value })} />
        <Button type="submit" loading={change.isPending}>{t('profile.changePassword')}</Button>
      </form>
    </Card>
  );
}
