/** Sign in, sign up, forgot password, reset password, verify email. */
import {
  forgotPasswordSchema, loginSchema, registerSchema, resetPasswordSchema, twoFactorCodeSchema, type LoginInput, type RegisterInput,
} from '@balligh/shared';
import { useMutation } from '@tanstack/react-query';
import { CheckCircle2, MailCheck, ShieldCheck } from 'lucide-react';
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

  // After the password (or Google), an account with two-step sign-in asks for the code from the app.
  const [mfa, setMfa] = useState(params.get('mfa') === '1');
  const login = useMutation({
    mutationFn: (input: LoginInput) => post<{ user?: SessionUser; mfaRequired?: boolean }>('/auth/login', input),
    onSuccess: (r) => {
      if (r.mfaRequired) { setMfa(true); return; }
      setUser(r.user!); navigate(safeNext(params.get('next')), { replace: true });
    },
    onError: errors.fromApi,
  });

  function submit(e: FormEvent) {
    e.preventDefault();
    if (errors.validate(loginSchema, form)) login.mutate(form);
  }

  if (mfa) {
    return <SecondStep onDone={(user, next) => { setUser(user); navigate(safeNext(next ?? params.get('next')), { replace: true }); }}
      onRestart={() => { setMfa(false); navigate('/login', { replace: true }); }} />;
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

/** The code from the authenticator app, or a recovery code when the phone is lost. */
function SecondStep({ onDone, onRestart }: { onDone: (user: SessionUser, next: string | null) => void; onRestart: () => void }) {
  const [code, setCode] = useState('');
  const [recovery, setRecovery] = useState(false);
  const errors = useFormErrors();
  const verify = useMutation({
    mutationFn: () => post<{ user: SessionUser; next: string | null }>('/auth/2fa/verify', { code }),
    onSuccess: (r) => onDone(r.user, r.next),
    onError: (e) => { setCode(''); errors.fromApi(e); },
  });
  const expired = errors.general === t('auth.mfaExpired');
  function submit(e: FormEvent) {
    e.preventDefault();
    if (errors.validate(twoFactorCodeSchema, { code })) verify.mutate();
  }
  return (
    <>
      <div className="mb-6 flex size-14 items-center justify-center rounded-2xl bg-brand-50 text-brand-700 dark:bg-brand-900/40 dark:text-brand-300">
        <ShieldCheck className="size-7" aria-hidden />
      </div>
      <Heading title={tr('التحقق بخطوتين')}
        subtitle={recovery ? tr('أدخل أحد الرموز الاحتياطية التي حفظتها عند التفعيل. كل رمز يعمل مرة واحدة.') : tr('افتح تطبيق المصادقة على جوالك وأدخل الرمز المكوّن من 6 أرقام لحساب بلّغ.')} />
      <form onSubmit={submit} noValidate className="space-y-4">
        {errors.general && <Alert tone="error">{errors.general}</Alert>}
        {expired ? <Button type="button" block size="lg" onClick={onRestart}>{tr('سجّل الدخول من جديد')}</Button> : <>
          <TextField key={String(recovery)} label={recovery ? tr('الرمز الاحتياطي') : tr('رمز التحقق')} dir="ltr" autoFocus
            inputMode={recovery ? 'text' : 'numeric'} autoComplete="one-time-code" maxLength={recovery ? 11 : 6}
            placeholder={recovery ? 'XXXXX-XXXXX' : '123456'}
            className={recovery ? 'text-center font-mono tracking-widest' : 'text-center font-mono text-2xl tracking-[0.5em]'}
            value={code} error={errors.fields.code}
            onChange={(e) => setCode(recovery ? e.target.value.toUpperCase() : e.target.value.replace(/\D/g, ''))} />
          <Button type="submit" block size="lg" loading={verify.isPending}>{tr('تحقق وادخل')}</Button>
        </>}
      </form>
      <div className="mt-6 flex flex-wrap items-center justify-between gap-2 text-sm">
        <button type="button" className="font-medium text-brand-700 hover:underline dark:text-brand-300" onClick={() => { setRecovery(!recovery); setCode(''); errors.reset(); }}>
          {recovery ? tr('استخدم رمز التطبيق') : tr('فقدت جوالك؟ استخدم رمزاً احتياطياً')}
        </button>
        <button type="button" className="text-muted hover:underline" onClick={onRestart}>{tr('رجوع')}</button>
      </div>
    </>
  );
}

/** Development helper: one click fills a seeded account. Not included in production builds. */
function DevAccounts({ onPick }: { onPick: (email: string) => void }) {
  // Your own trial accounts come from apps/web/.env.local (never uploaded), e.g.
  //   VITE_DEV_ACCOUNTS=USER=you@gmail.com,REVIEWER=…,ORG_ADMIN=…,ADMIN=…
  // Without it, the seeded @balligh.test accounts.
  const mine = Object.fromEntries(String(import.meta.env.VITE_DEV_ACCOUNTS ?? '').split(',').map((x) => x.split('=').map((y) => y.trim())).filter(([k, v]) => k && v));
  const accounts = (['USER', 'REVIEWER', 'ORG_ADMIN', 'ADMIN'] as const).map((role) => [
    mine[role] ?? { USER: 'citizen@balligh.test', REVIEWER: 'reviewer@balligh.test', ORG_ADMIN: 'org@balligh.test', ADMIN: 'admin@balligh.test' }[role],
    t(`roles.${role}`),
  ]);
  return (
    <div className="mt-8 rounded-xl border border-dashed border-line p-4">
      <p className="mb-2 text-sm font-semibold text-muted">{t('auth.devAccounts')}</p>
      <div className="flex flex-wrap gap-2">
        {accounts.map(([email, label]) => (
          <button key={email} type="button" onClick={() => onPick(email)} title={email} className="rounded-lg bg-surface-2 px-3 py-1.5 text-sm hover:bg-brand-50 dark:hover:bg-brand-900/30">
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
