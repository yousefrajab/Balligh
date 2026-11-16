/**
 * Account identity: change the email safely, set a first password (Google accounts), and the accounts
 * linked for quick sign-in.
 */
import { changeEmailSchema, setPasswordSchema } from '@balligh/shared';
import { useMutation } from '@tanstack/react-query';
import { CheckCircle2, KeyRound, Link2, Mail, MailWarning, Unlink } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router';
import { useSession, type SessionUser } from '../../../auth/session';
import { GoogleLogo, useProviders } from '../../../components/socialLogin';
import { Alert, Button, buttonClass, Card, Modal, PasswordField, TextField } from '../../../components/ui';
import { useFormErrors } from '../../../hooks/useFormErrors';
import { del, post } from '../../../lib/api';
import { errorText, t, tr } from '../../../i18n';

/** The email row of the details form: the address, its state, and "change". */
export function EmailControl() {
  const { user, setUser } = useSession();
  const [open, setOpen] = useState(false);
  const cancel = useMutation({ mutationFn: () => del<{ user: SessionUser }>('/auth/email/change'), onSuccess: ({ user: u }) => setUser(u) });
  const u = user!;
  return (
    <div>
      <p className="mb-1.5 text-sm font-medium">{t('auth.email')}</p>
      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-line bg-surface-2 px-3 py-2.5">
        <Mail className="size-4 shrink-0 text-muted" aria-hidden />
        <span dir="ltr" className="min-w-0 flex-1 truncate text-start">{u.email}</span>
        {u.emailVerified
          ? <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 dark:text-emerald-300"><CheckCircle2 className="size-3.5" />{tr('مؤكَّد')}</span>
          : <span className="text-xs font-semibold text-amber-700 dark:text-amber-300">{tr('غير مؤكَّد')}</span>}
        <Button type="button" size="sm" variant="ghost" onClick={() => setOpen(true)}>{tr('تغيير')}</Button>
      </div>
      {u.pendingEmail && (
        <div className="mt-2 flex flex-wrap items-center gap-2 rounded-lg bg-amber-50 p-2.5 text-sm text-amber-900 dark:bg-amber-950/30 dark:text-amber-100" role="status">
          <MailWarning className="size-4 shrink-0" aria-hidden />
          <span className="flex-1">{tr('بانتظار التأكيد: أرسلنا رابطاً إلى')}{' '}<b dir="ltr">{u.pendingEmail}</b>. {tr('لن يتغير بريدك حتى يُفتح.')}</span>
          <button type="button" className="text-xs font-semibold underline" onClick={() => cancel.mutate()}>{tr('إلغاء الطلب')}</button>
        </div>
      )}
      {open && <ChangeEmailModal onClose={() => setOpen(false)} />}
    </div>
  );
}

function ChangeEmailModal({ onClose }: { onClose: () => void }) {
  const { user, setUser } = useSession();
  const [form, setForm] = useState({ newEmail: '', password: '' });
  const errors = useFormErrors();
  const change = useMutation({
    mutationFn: () => post<{ user: SessionUser }>('/auth/email/change', form),
    onSuccess: ({ user: u }) => { setUser(u); onClose(); },
    onError: errors.fromApi,
    meta: { success: tr('أرسلنا رابط التأكيد إلى بريدك الجديد. افتحه خلال ساعة.') },
  });
  function submit(e: FormEvent) {
    e.preventDefault();
    if (errors.validate(changeEmailSchema, form)) change.mutate();
  }
  if (!user!.hasPassword) {
    return (
      <Modal title={tr('تغيير البريد')} onClose={onClose}>
        <Alert tone="info">{tr('حسابك أُنشئ بحساب Google. عيّن كلمة مرور أولاً (من بطاقة كلمة المرور)، ثم غيّر البريد.')}</Alert>
      </Modal>
    );
  }
  return (
    <Modal title={tr('تغيير البريد')} onClose={onClose}>
      <form className="space-y-4" onSubmit={submit} noValidate>
        <ol className="list-decimal space-y-1 ps-5 text-sm text-ink-2">
          <li>{tr('نرسل رابط تأكيد إلى البريد الجديد، ولا يتغير شيء حتى تفتحه.')}</li>
          <li>{tr('ونخبر بريدك الحالي بالطلب، احتياطاً.')}</li>
          <li>{tr('بعد التأكيد تخرج من كل الأجهزة، وتدخل بالبريد الجديد.')}</li>
        </ol>
        {errors.general && <Alert tone="error">{errors.general}</Alert>}
        <TextField label={tr('البريد الجديد')} type="email" dir="ltr" autoComplete="email" value={form.newEmail} error={errors.fields.newEmail}
          onChange={(e) => setForm({ ...form, newEmail: e.target.value })} />
        <PasswordField label={t('profile.currentPassword')} autoComplete="current-password" value={form.password} error={errors.fields.password}
          onChange={(e) => setForm({ ...form, password: e.target.value })} />
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>{t('common.cancel')}</Button>
          <Button type="submit" loading={change.isPending}>{tr('أرسل رابط التأكيد')}</Button>
        </div>
      </form>
    </Modal>
  );
}

/** For accounts created with Google: a first password, no current one to type. */
export function SetPasswordForm() {
  const { setUser } = useSession();
  const [form, setForm] = useState({ newPassword: '' });
  const errors = useFormErrors();
  const set = useMutation({
    mutationFn: () => post<{ user: SessionUser }>('/auth/set-password', form),
    onSuccess: ({ user }) => setUser(user),
    onError: errors.fromApi,
    meta: { success: tr('عُيّنت كلمة المرور. تستطيع الآن الدخول بالبريد أو بحساب Google.') },
  });
  function submit(e: FormEvent) {
    e.preventDefault();
    if (errors.validate(setPasswordSchema, form)) set.mutate();
  }
  return (
    <Card>
      <h2 className="mb-1 flex items-center gap-2 text-lg font-semibold"><KeyRound className="size-5 text-brand-600" />{tr('عيّن كلمة مرور')}</h2>
      <p className="mb-4 text-sm text-ink-2">{tr('أنشأت حسابك بحساب Google. كلمة مرور خاصة ببلّغ تتيح لك الدخول بالبريد أيضاً، وتغيير البريد، وفصل Google.')}</p>
      <form onSubmit={submit} noValidate className="space-y-4">
        {errors.general && <Alert tone="error">{errors.general}</Alert>}
        <PasswordField label={t('auth.newPassword')} autoComplete="new-password" hint={t('auth.passwordHint')} value={form.newPassword}
          error={errors.fields.newPassword} onChange={(e) => setForm({ newPassword: e.target.value })} />
        <Button type="submit" loading={set.isPending}>{tr('عيّن كلمة المرور')}</Button>
      </form>
    </Card>
  );
}

/** Quick sign-in accounts linked to this one. */
export function LinkedAccountsCard() {
  const { user, setUser } = useSession();
  const providers = useProviders();
  const [params] = useSearchParams();
  const unlink = useMutation({
    mutationFn: () => del<{ user: SessionUser }>('/auth/google'),
    onSuccess: ({ user: u }) => setUser(u),
    meta: { success: tr('فُصل حساب Google.') },
  });
  const result = params.get('google');
  const notices: Record<string, [string, 'success' | 'error' | 'info']> = {
    linked: [tr('رُبط حساب Google. تستطيع الدخول به بضغطة.'), 'success'],
    taken: [tr('حساب Google هذا مربوط بحساب آخر في بلّغ.'), 'error'],
    cancelled: [tr('ألغيت الربط.'), 'info'],
    failed: [tr('تعذّر الربط بحساب Google. حاول مرة أخرى.'), 'error'],
    unverified: [tr('بريد حساب Google هذا غير مؤكَّد لدى Google.'), 'error'],
  };
  const u = user!;
  return (
    <Card className="mt-6">
      <h2 className="mb-1 flex items-center gap-2 text-lg font-semibold"><Link2 className="size-5 text-brand-600" />{tr('الدخول السريع')}</h2>
      <p className="mb-4 text-sm text-ink-2">{tr('اربط حسابك لتدخل بضغطة واحدة، دون كتابة كلمة المرور.')}</p>
      {result && notices[result] && (
        <div className="mb-4"><Alert tone={notices[result][1]}>{notices[result][0]}</Alert></div>
      )}
      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-line p-4">
        <GoogleLogo className="size-7" />
        <div className="min-w-48 flex-1">
          <p className="font-semibold">Google</p>
          <p className="text-sm text-ink-2">
            {u.googleLinked ? tr('مربوط: اضغط «المتابعة باستخدام Google» في صفحة الدخول.')
              : providers.data?.google ? tr('غير مربوط.') : tr('الدخول بحساب Google غير مفعّل على الخادم بعد.')}
          </p>
        </div>
        {u.googleLinked ? (
          <Button variant="ghost" size="sm" onClick={() => unlink.mutate()} loading={unlink.isPending} disabled={!u.hasPassword}
            title={!u.hasPassword ? tr('عيّن كلمة مرور أولاً، وإلا لن تستطيع الدخول') : undefined}>
            <Unlink className="size-4" />{' '}{tr('فصل')}
          </Button>
        ) : providers.data?.google && (
          <a href="/api/v1/auth/google/start?mode=link" className={buttonClass('secondary', 'sm')}><GoogleLogo className="size-4" />{' '}{tr('ربط حساب Google')}</a>
        )}
      </div>
      {unlink.isError && <p className="mt-2 text-sm text-red-600" role="alert">{errorText(unlink.error)}</p>}
    </Card>
  );
}
