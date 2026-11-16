/** Sign in, sign up, forgot password, reset password, verify email. */
import {
  forgotPasswordSchema, loginSchema, registerSchema, resetPasswordSchema, type LoginInput, type RegisterInput,
} from '@balligh/shared';
import { useMutation } from '@tanstack/react-query';
import { CheckCircle2, MailCheck } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { useSession, type SessionUser } from '../../auth/session';
import { Alert, Button, buttonClass, Checkbox, PasswordField, Spinner, TextField } from '../../components/ui';
import { OAuthNotice, SocialLogin } from '../../components/socialLogin';
import { useFormErrors } from '../../hooks/useFormErrors';
import { post } from '../../lib/api';
import { errorText, t, tr } from '../../i18n';

function Heading({ title, subtitle }: { title: string; subtitle: string }) {
  return (
    <div className="mb-8">
      <h1 className="text-3xl font-bold">{title}</h1>
      <p className="mt-2 text-ink-2">{subtitle}</p>
    </div>
  );
}

/** Only allow relative in-app paths after login (no open redirects). */
function safeNext(next: string | null) {
  return next && next.startsWith('/') && !next.startsWith('//') ? next : '/app';
}

// ───────── Login ─────────
export function LoginPage() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const { setUser } = useSession();
  const [form, setForm] = useState<LoginInput>({ email: '', password: '', remember: false });
  const errors = useFormErrors();

  const login = useMutation({
    mutationFn: (input: LoginInput) => post<{ user: SessionUser }>('/auth/login', input),
    onSuccess: ({ user }) => { setUser(user); navigate(safeNext(params.get('next')), { replace: true }); },
    onError: errors.fromApi,
  });

  function submit(e: FormEvent) {
    e.preventDefault();
    if (errors.validate(loginSchema, form)) login.mutate(form);
  }

  return (
    <>
      <Heading title={t('auth.loginTitle')} subtitle={t('auth.loginSubtitle')} />
      <OAuthNotice code={params.get('oauth')} />
      <SocialLogin next={safeNext(params.get('next'))} remember={!!form.remember} />
      <form onSubmit={submit} noValidate className="space-y-4">
        {errors.general && <Alert tone="error">{errors.general}</Alert>}
        <TextField label={t('auth.email')} type="email" autoComplete="email" dir="ltr"
          value={form.email} error={errors.fields.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
        <div>
          <PasswordField label={t('auth.password')} autoComplete="current-password"
            value={form.password} error={errors.fields.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
          <div className="mt-2 flex items-center justify-between">
            <Checkbox label={t('auth.remember')} checked={!!form.remember} onChange={(e) => setForm({ ...form, remember: e.target.checked })} />
            <Link to="/forgot-password" className="text-sm font-medium text-brand-700 dark:text-brand-300">{t('auth.forgot')}</Link>
          </div>
        </div>
        <Button type="submit" block size="lg" loading={login.isPending}>{t('auth.submitLogin')}</Button>
      </form>
      <p className="mt-6 text-center text-ink-2">
        {t('auth.noAccount')} <Link to={`/register${params.get('next') ? `?next=${encodeURIComponent(params.get('next')!)}` : ''}`} className="font-semibold text-brand-700 dark:text-brand-300">{t('nav.register')}</Link>
      </p>
      {import.meta.env.DEV && <DevAccounts onPick={(email) => setForm({ email, password: 'Balligh@2026', remember: false })} />}
    </>
  );
}

/** Development helper: one click fills a seeded account. Not included in production builds. */
function DevAccounts({ onPick }: { onPick: (email: string) => void }) {
  const accounts = [
    ['citizen@balligh.test', t('roles.USER')], ['reviewer@balligh.test', t('roles.REVIEWER')],
    ['org@balligh.test', t('roles.ORG_ADMIN')], ['admin@balligh.test', t('roles.ADMIN')],
  ];
  return (
    <div className="mt-8 rounded-xl border border-dashed border-line p-4">
      <p className="mb-2 text-sm font-semibold text-muted">{t('auth.devAccounts')}</p>
      <div className="flex flex-wrap gap-2">
        {accounts.map(([email, label]) => (
          <button key={email} type="button" onClick={() => onPick(email)} className="rounded-lg bg-surface-2 px-3 py-1.5 text-sm hover:bg-brand-50 dark:hover:bg-brand-900/30">
            {label}
          </button>
        ))}
      </div>
    </div>
  );
}

// ───────── Register ─────────
export function RegisterPage() {
  const navigate = useNavigate();
  const { setUser } = useSession();
  const [params] = useSearchParams();
  const [form, setForm] = useState<RegisterInput>({ name: '', email: params.get('email') ?? '', phone: '', password: '' });
  const errors = useFormErrors();

  const register = useMutation({
    mutationFn: (input: RegisterInput) => post<{ user: SessionUser }>('/auth/register', input),
    onSuccess: ({ user }) => { setUser(user); navigate(safeNext(params.get('next')), { replace: true }); },
    onError: errors.fromApi,
  });

  function submit(e: FormEvent) {
    e.preventDefault();
    if (errors.validate(registerSchema, form)) register.mutate(form);
  }
  const bind = (k: keyof RegisterInput) => ({
    value: form[k] ?? '', error: errors.fields[k], onChange: (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value }),
  });

  return (
    <>
      <Heading title={t('auth.registerTitle')} subtitle={t('auth.registerSubtitle')} />
      <SocialLogin next={safeNext(params.get('next'))} label={tr('التسجيل باستخدام Google')} />
      <form onSubmit={submit} noValidate className="space-y-4">
        {errors.general && <Alert tone="error">{errors.general}</Alert>}
        <TextField label={t('auth.name')} autoComplete="name" {...bind('name')} />
        <TextField label={t('auth.email')} type="email" autoComplete="email" dir="ltr" {...bind('email')} />
        <TextField label={t('auth.phone')} type="tel" autoComplete="tel" dir="ltr" optional {...bind('phone')} />
        <PasswordField label={t('auth.password')} autoComplete="new-password" hint={t('auth.passwordHint')} {...bind('password')} />
        <Button type="submit" block size="lg" loading={register.isPending}>{t('auth.submitRegister')}</Button>
        <p className="text-center text-sm text-muted">
          {t('auth.agree')} <Link to="/terms" className="underline">{t('nav.terms')}</Link> {t('auth.and')}
          <Link to="/privacy" className="underline">{t('nav.privacy')}</Link>.
        </p>
      </form>
      <p className="mt-6 text-center text-ink-2">
        {t('auth.haveAccount')} <Link to="/login" className="font-semibold text-brand-700 dark:text-brand-300">{t('nav.login')}</Link>
      </p>
    </>
  );
}

// ───────── Forgot password ─────────
export function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const errors = useFormErrors();
  const send = useMutation({ mutationFn: (e: string) => post('/auth/forgot-password', { email: e }), onError: errors.fromApi });

  function submit(e: FormEvent) {
    e.preventDefault();
    if (errors.validate(forgotPasswordSchema, { email })) send.mutate(email);
  }

  return (
    <>
      <Heading title={t('auth.forgotTitle')} subtitle={t('auth.forgotSubtitle')} />
      {send.isSuccess ? (
        <Result icon={<MailCheck className="size-12 text-brand-600" />} text={t('auth.forgotSent')} />
      ) : (
        <form onSubmit={submit} noValidate className="space-y-4">
          {errors.general && <Alert tone="error">{errors.general}</Alert>}
          <TextField label={t('auth.email')} type="email" autoComplete="email" dir="ltr"
            value={email} error={errors.fields.email} onChange={(e) => setEmail(e.target.value)} />
          <Button type="submit" block size="lg" loading={send.isPending}>{t('auth.sendLink')}</Button>
        </form>
      )}
      <BackToLogin />
    </>
  );
}

// ───────── Reset password ─────────
export function ResetPasswordPage() {
  const [params] = useSearchParams();
  const token = params.get('token') ?? '';
  const [password, setPassword] = useState('');
  const errors = useFormErrors();
  const reset = useMutation({ mutationFn: () => post('/auth/reset-password', { token, password }), onError: errors.fromApi });

  function submit(e: FormEvent) {
    e.preventDefault();
    if (errors.validate(resetPasswordSchema, { token, password })) reset.mutate();
  }

  return (
    <>
      <Heading title={t('auth.resetTitle')} subtitle={t('auth.resetSubtitle')} />
      {!token ? (
        <Alert tone="error">{t('auth.missingToken')}</Alert>
      ) : reset.isSuccess ? (
        <Result icon={<CheckCircle2 className="size-12 text-brand-600" />} text={t('auth.resetDone')}>
          <Link to="/login" className={buttonClass('primary')}>{t('nav.login')}</Link>
        </Result>
      ) : (
        <form onSubmit={submit} noValidate className="space-y-4">
          {errors.general && <Alert tone="error">{errors.general}</Alert>}
          <PasswordField label={t('auth.newPassword')} autoComplete="new-password" hint={t('auth.passwordHint')}
            value={password} error={errors.fields.password} onChange={(e) => setPassword(e.target.value)} />
          <Button type="submit" block size="lg" loading={reset.isPending}>{t('auth.submitReset')}</Button>
        </form>
      )}
      <BackToLogin />
    </>
  );
}

// ───────── Verify email ─────────
export function VerifyEmailPage() {
  const [params] = useSearchParams();
  const token = params.get('token') ?? '';
  const { user, setUser } = useSession();
  const verify = useMutation({ mutationFn: () => post('/auth/verify-email', { token }) });
  const started = useRef(false);

  useEffect(() => {
    if (token && !started.current) {
      started.current = true; // StrictMode runs effects twice; the token can only be used once
      verify.mutate(undefined, { onSuccess: () => user && setUser({ ...user, emailVerified: true }) });
    }
  }, [token, verify, user, setUser]);

  return (
    <>
      <Heading title={t('auth.verifyTitle')} subtitle="" />
      {!token && <Alert tone="error">{t('auth.missingToken')}</Alert>}
      {verify.isPending && <Spinner label={t('auth.verifying')} />}
      {verify.isError && <Alert tone="error">{errorText(verify.error)}</Alert>}
      {verify.isSuccess && (
        <Result icon={<CheckCircle2 className="size-12 text-brand-600" />} text={t('auth.verified')}>
          <Link to={user ? '/app' : '/login'} className={buttonClass('primary')}>{user ? t('nav.dashboard') : t('nav.login')}</Link>
        </Result>
      )}
    </>
  );
}

// ───────── Confirm a new account email (link sent to the new inbox) ─────────
export function ConfirmEmailPage() {
  const [params] = useSearchParams();
  const token = params.get('token') ?? '';
  const { setUser } = useSession();
  const confirm = useMutation({ mutationFn: () => post<{ ok: true; email: string }>('/auth/email/confirm', { token }) });
  const started = useRef(false);

  useEffect(() => {
    if (token && !started.current) {
      started.current = true; // the link works once
      // Every session ended on the server, this one too: sign in again with the new email.
      confirm.mutate(undefined, { onSuccess: () => setUser(null) });
    }
  }, [token, confirm, setUser]);

  return (
    <>
      <Heading title={tr('تأكيد البريد الجديد')} subtitle="" />
      {!token && <Alert tone="error">{t('auth.missingToken')}</Alert>}
      {confirm.isPending && <Spinner label={t('auth.verifying')} />}
      {confirm.isError && <Alert tone="error">{errorText(confirm.error)}</Alert>}
      {confirm.isSuccess && (
        <Result icon={<MailCheck className="size-12 text-brand-600" />}
          text={tr('أصبح بريد حسابك {0}. خرج الحساب من كل الأجهزة احتياطاً، فسجّل الدخول بالبريد الجديد.', confirm.data.email)}>
          <Link to="/login" className={buttonClass('primary')}>{t('nav.login')}</Link>
        </Result>
      )}
    </>
  );
}

function Result({ icon, text, children }: { icon: ReactNode; text: string; children?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-4 rounded-card border border-line bg-surface p-8 text-center">
      {icon}
      <p className="leading-7 text-ink-2">{text}</p>
      {children}
    </div>
  );
}

function BackToLogin() {
  return (
    <p className="mt-6 text-center">
      <Link to="/login" className="font-medium text-brand-700 dark:text-brand-300">{t('auth.backToLogin')}</Link>
    </p>
  );
}
