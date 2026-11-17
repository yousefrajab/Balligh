/**
 * Two-step sign-in, in the profile: set it up (QR code → first code → recovery codes), turn it off, or
 * get new recovery codes. Required for staff when the server says so (the banner in the app sends them here).
 */
import { useMutation } from '@tanstack/react-query';
import { Check, Copy, Download, KeyRound, ShieldAlert, ShieldCheck, Smartphone } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { useSession, type SessionUser } from '../../../auth/session';
import { Alert, Button, Card, Modal, PasswordField, TextField } from '../../../components/ui';
import { useFormErrors } from '../../../hooks/useFormErrors';
import { get, post } from '../../../lib/api';
import { t, tr } from '../../../i18n';

type Setup = { secret: string; uri: string; qr: string };

export function TwoFactorCard() {
  const { user } = useSession();
  const [dialog, setDialog] = useState<null | 'setup' | 'disable' | 'renew'>(null);
  const u = user!;
  return (
    <Card className="mt-6">
      <div id="two-factor" className="flex flex-wrap items-start gap-4">
        <span className={u.twoFactor
          ? 'flex size-12 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300'
          : 'flex size-12 shrink-0 items-center justify-center rounded-xl bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300'}>
          {u.twoFactor ? <ShieldCheck className="size-6" /> : <ShieldAlert className="size-6" />}
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="text-lg font-semibold">{tr('التحقق بخطوتين')}</h2>
          <p className="mt-1 text-sm text-ink-2">
            {u.twoFactor
              ? tr('مفعّل: عند كل دخول نطلب كلمة المرور ورمزاً من تطبيق المصادقة على جوالك. حتى لو سُرقت كلمة مرورك، لا يدخل أحد دون جوالك.')
              : tr('أضف خطوة ثانية للدخول: رمز يتغير كل 30 ثانية من تطبيق على جوالك (Google Authenticator أو Microsoft Authenticator). حتى لو سُرقت كلمة مرورك، لا يدخل أحد دون جوالك.')}
          </p>
          {u.twoFactorSetupRequired && <div className="mt-3"><Alert tone="warning">{tr('حسابك من فريق العمل: أدوات المراجعة والإدارة لا تفتح حتى تفعّل التحقق بخطوتين.')}</Alert></div>}
          <div className="mt-4 flex flex-wrap gap-2">
            {u.twoFactor ? <>
              <Button size="sm" variant="secondary" onClick={() => setDialog('renew')}><KeyRound className="size-4" />{' '}{tr('رموز احتياطية جديدة')}</Button>
              <Button size="sm" variant="ghost" onClick={() => setDialog('disable')}>{tr('إيقاف')}</Button>
            </> : <Button size="sm" onClick={() => setDialog('setup')}><Smartphone className="size-4" />{' '}{tr('فعّل التحقق بخطوتين')}</Button>}
          </div>
        </div>
      </div>
      {dialog === 'setup' && <SetupModal onClose={() => setDialog(null)} />}
      {dialog === 'disable' && <DisableModal onClose={() => setDialog(null)} />}
      {dialog === 'renew' && <RenewModal onClose={() => setDialog(null)} />}
    </Card>
  );
}

/** Three steps in one dialog: confirm the password → scan and type the first code → keep the recovery codes. */
function SetupModal({ onClose }: { onClose: () => void }) {
  const { user, setUser } = useSession();
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [setup, setSetup] = useState<Setup | null>(null);
  const [codes, setCodes] = useState<string[] | null>(null);
  const errors = useFormErrors();
  const start = useMutation({ mutationFn: () => post<Setup>('/auth/2fa/setup', { password }), onSuccess: setSetup, onError: errors.fromApi });
  const enable = useMutation({
    mutationFn: () => post<{ user: SessionUser; recoveryCodes: string[] }>('/auth/2fa/enable', { code }),
    onSuccess: (r) => setCodes(r.recoveryCodes),
    onError: (e) => { setCode(''); errors.fromApi(e); },
  });
  // The session (with the staff powers it unlocks) is refreshed only when the dialog closes, so the
  // recovery codes stay on screen until the user has kept them.
  const finish = async () => {
    try { const r = await get<{ user: SessionUser | null }>('/auth/me'); if (r.user) setUser(r.user); } finally { onClose(); }
  };

  if (codes) {
    return (
      <Modal title={tr('احفظ الرموز الاحتياطية')} onClose={finish}>
        <RecoveryCodes codes={codes} />
        <Button block className="mt-5" onClick={finish}>{tr('حفظتها، تم')}</Button>
      </Modal>
    );
  }
  return (
    <Modal title={tr('تفعيل التحقق بخطوتين')} onClose={onClose}>
      {!setup ? (
        <form className="space-y-4" noValidate onSubmit={(e: FormEvent) => { e.preventDefault(); start.mutate(); }}>
          <p className="text-sm text-ink-2">{tr('ثبّت تطبيق مصادقة على جوالك إن لم يكن لديك: Google Authenticator أو Microsoft Authenticator (مجانيان).')}</p>
          {errors.general && <Alert tone="error">{errors.general}</Alert>}
          {user!.hasPassword && <PasswordField label={t('profile.currentPassword')} autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={onClose}>{t('common.cancel')}</Button>
            <Button type="submit" loading={start.isPending}>{tr('التالي')}</Button>
          </div>
        </form>
      ) : (
        <form className="space-y-4" noValidate onSubmit={(e: FormEvent) => { e.preventDefault(); enable.mutate(); }}>
          <ol className="list-decimal space-y-1 ps-5 text-sm text-ink-2">
            <li>{tr('في التطبيق اضغط «+» ثم «مسح رمز QR»، ووجّه الكاميرا إلى الرمز.')}</li>
            <li>{tr('اكتب هنا الرمز المكوّن من 6 أرقام الذي يظهر في التطبيق.')}</li>
          </ol>
          <div className="mx-auto w-48 rounded-2xl bg-white p-3 shadow-card ring-1 ring-line [&_svg]:h-auto [&_svg]:w-full" role="img"
            aria-label={tr('رمز QR لإضافة الحساب إلى التطبيق')} dangerouslySetInnerHTML={{ __html: setup.qr }} />
          <details className="rounded-lg bg-surface-2 p-3 text-sm">
            <summary className="cursor-pointer font-medium">{tr('لا تستطيع المسح؟')}</summary>
            <p className="mt-2 text-ink-2">{tr('على الجوال نفسه:')}{' '}<a href={setup.uri} className="font-medium text-brand-700 underline dark:text-brand-300">{tr('افتح في التطبيق')}</a>. {tr('أو أدخل هذا المفتاح يدوياً:')}</p>
            <p className="mt-2 select-all rounded-md bg-surface px-2 py-1.5 text-center font-mono text-sm tracking-wider" dir="ltr">{setup.secret}</p>
          </details>
          {errors.general && <Alert tone="error">{errors.general}</Alert>}
          <TextField label={tr('رمز التحقق')} dir="ltr" inputMode="numeric" autoComplete="one-time-code" maxLength={6} placeholder="123456"
            className="text-center font-mono text-xl tracking-[0.4em]" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={onClose}>{t('common.cancel')}</Button>
            <Button type="submit" loading={enable.isPending} disabled={code.length !== 6}>{tr('فعّل')}</Button>
          </div>
        </form>
      )}
    </Modal>
  );
}

function DisableModal({ onClose }: { onClose: () => void }) {
  const { user, setUser } = useSession();
  const [form, setForm] = useState({ password: '', code: '' });
  const errors = useFormErrors();
  const off = useMutation({
    mutationFn: () => post<{ user: SessionUser }>('/auth/2fa/disable', form),
    onSuccess: (r) => { setUser(r.user); onClose(); },
    onError: errors.fromApi,
    meta: { success: tr('أُوقف التحقق بخطوتين.') },
  });
  return (
    <Modal title={tr('إيقاف التحقق بخطوتين')} onClose={onClose}>
      <form className="space-y-4" noValidate onSubmit={(e: FormEvent) => { e.preventDefault(); off.mutate(); }}>
        <Alert tone="warning">{tr('بعد الإيقاف يكفي من يعرف كلمة مرورك للدخول إلى حسابك.')}{user!.memberships.length > 0 || user!.role === 'ADMIN' ? ` ${tr('وقد تُغلق أدوات فريق العمل إن كانت المنصة تشترطه.')}` : ''}</Alert>
        {errors.general && <Alert tone="error">{errors.general}</Alert>}
        {user!.hasPassword && <PasswordField label={t('profile.currentPassword')} autoComplete="current-password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />}
        <TextField label={tr('رمز من التطبيق أو رمز احتياطي')} dir="ltr" autoComplete="one-time-code" value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} />
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>{t('common.cancel')}</Button>
          <Button type="submit" variant="danger" loading={off.isPending}>{tr('أوقف')}</Button>
        </div>
      </form>
    </Modal>
  );
}

function RenewModal({ onClose }: { onClose: () => void }) {
  const [code, setCode] = useState('');
  const [codes, setCodes] = useState<string[] | null>(null);
  const errors = useFormErrors();
  const renew = useMutation({ mutationFn: () => post<{ recoveryCodes: string[] }>('/auth/2fa/recovery-codes', { code }), onSuccess: (r) => setCodes(r.recoveryCodes), onError: errors.fromApi });
  return (
    <Modal title={tr('رموز احتياطية جديدة')} onClose={onClose}>
      {codes ? <><RecoveryCodes codes={codes} /><Button block className="mt-5" onClick={onClose}>{tr('حفظتها، تم')}</Button></> : (
        <form className="space-y-4" noValidate onSubmit={(e: FormEvent) => { e.preventDefault(); renew.mutate(); }}>
          <p className="text-sm text-ink-2">{tr('تتوقف الرموز القديمة كلها، وتحصل على عشرة رموز جديدة.')}</p>
          {errors.general && <Alert tone="error">{errors.general}</Alert>}
          <TextField label={tr('رمز التحقق')} dir="ltr" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={onClose}>{t('common.cancel')}</Button>
            <Button type="submit" loading={renew.isPending} disabled={code.length !== 6}>{tr('أنشئ رموزاً جديدة')}</Button>
          </div>
        </form>
      )}
    </Modal>
  );
}

/** Shown once: copy or download them; afterwards only their fingerprints exist on the server. */
function RecoveryCodes({ codes }: { codes: string[] }) {
  const [copied, setCopied] = useState(false);
  const text = `${tr('رموز بلّغ الاحتياطية')} — ${new Date().toLocaleDateString()}\n${codes.join('\n')}\n`;
  const download = () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: 'text/plain' }));
    a.download = 'balligh-recovery-codes.txt';
    a.click();
    URL.revokeObjectURL(a.href);
  };
  return (
    <div>
      <Alert tone="warning">{tr('إذا فقدت جوالك، هذه الرموز هي طريقك الوحيد للدخول. احفظها في مكان آمن (ورقة أو ملف)، فلن نعرضها مرة أخرى. كل رمز يعمل مرة واحدة.')}</Alert>
      <ul className="mt-4 grid grid-cols-2 gap-2 rounded-xl bg-surface-2 p-4 font-mono text-sm" dir="ltr">
        {codes.map((c) => <li key={c} className="rounded-md bg-surface px-2 py-1.5 text-center tracking-wider">{c}</li>)}
      </ul>
      <div className="mt-3 flex gap-2">
        <Button type="button" size="sm" variant="secondary" onClick={() => { navigator.clipboard?.writeText(text); setCopied(true); }}>
          {copied ? <Check className="size-4" /> : <Copy className="size-4" />}{' '}{copied ? tr('نُسخت') : tr('نسخ')}
        </Button>
        <Button type="button" size="sm" variant="secondary" onClick={download}><Download className="size-4" />{' '}{tr('تنزيل ملف')}</Button>
      </div>
    </div>
  );
}
