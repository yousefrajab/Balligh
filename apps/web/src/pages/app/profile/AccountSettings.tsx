import { NOTIFICATION_GROUPS, type NotificationGroup, type NotificationPrefs } from '@balligh/shared';
import { useMutation } from '@tanstack/react-query';
import { Bell, LogOut, Mail, MonitorSmartphone, Smartphone, TriangleAlert } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { useSession, type SessionUser } from '../../../auth/session';
import { Alert, Button, Card, cx, Modal, PasswordField } from '../../../components/ui';
import { PushDeviceControl } from '../../../components/push';
import { post, put } from '../../../lib/api';
import { errorText, t, tr } from '../../../i18n';

/** SPEC page 23: which notifications arrive in the app and which by email, per group. */
export function NotificationPrefsCard() {
  const { user, setUser } = useSession();
  const [prefs, setPrefs] = useState<NotificationPrefs>(user!.notificationPrefs);
  const save = useMutation({
    mutationFn: () => put<{ user: SessionUser }>('/auth/notification-prefs', prefs),
    onSuccess: ({ user: u }) => setUser(u),
  });
  const dirty = JSON.stringify(prefs) !== JSON.stringify(user!.notificationPrefs);
  const flip = (g: NotificationGroup, channel: 'inApp' | 'email' | 'push') => {
    save.reset();
    setPrefs({ ...prefs, [g]: { ...prefs[g], [channel]: !prefs[g][channel] } });
  };

  return (
    <Card className="mt-6">
      <div className="mb-2 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold">{t('profile.notifTitle')}</h2>
          <p className="text-sm text-ink-2">{t('profile.notifSubtitle')}</p>
        </div>
        <div className="flex gap-6 text-xs font-medium text-muted max-sm:hidden" aria-hidden>
          <span className="flex w-14 items-center justify-center gap-1"><Bell className="size-3.5" /> {t('profile.inApp')}</span>
          <span className="flex w-14 items-center justify-center gap-1"><Mail className="size-3.5" /> {t('profile.byEmail')}</span>
          <span className="flex w-14 items-center justify-center gap-1"><Smartphone className="size-3.5" /> {t('profile.onDevice')}</span>
        </div>
      </div>
      <PushDeviceControl />
      <ul className="divide-y divide-line">
        {NOTIFICATION_GROUPS.map((g) => (
          <li key={g} className="flex flex-wrap items-center gap-x-6 gap-y-2 py-3">
            <div className="min-w-48 flex-1">
              <p className="font-medium">{t(`profile.groups.${g}`)}</p>
              <p className="text-sm text-muted">{t(`profile.groups.${g}Hint`)}</p>
            </div>
            <div className="flex gap-6">
              <Toggle label={`${t(`profile.groups.${g}`)}: ${t('profile.inApp')}`} short={t('profile.inApp')} on={prefs[g].inApp} onChange={() => flip(g, 'inApp')} />
              <Toggle label={`${t(`profile.groups.${g}`)}: ${t('profile.byEmail')}`} short={t('profile.byEmail')} on={prefs[g].email} onChange={() => flip(g, 'email')} />
              <Toggle label={`${t(`profile.groups.${g}`)}: ${t('profile.onDevice')}`} short={t('profile.onDevice')} on={prefs[g].push} onChange={() => flip(g, 'push')} />
            </div>
          </li>
        ))}
      </ul>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <Button onClick={() => save.mutate()} loading={save.isPending} disabled={!dirty}>{t('common.save')}</Button>
        {save.isSuccess && !dirty && <span className="text-sm text-emerald-700 dark:text-emerald-300" role="status">{t('profile.notifSaved')}</span>}
        {save.isError && <span className="text-sm text-red-600" role="alert">{errorText(save.error)}</span>}
      </div>
    </Card>
  );
}

function Toggle({ label, short, on, onChange }: { label: string; short: string; on: boolean; onChange: () => void }) {
  return (
    <label className="flex w-14 cursor-pointer flex-col items-center gap-1">
      <input type="checkbox" role="switch" aria-checked={on} className="peer sr-only" checked={on} onChange={onChange} aria-label={label} />
      <span aria-hidden className={cx('relative h-6 w-11 rounded-full transition-colors peer-focus-visible:ring-2 peer-focus-visible:ring-brand-500 peer-focus-visible:ring-offset-2',
        on ? 'bg-brand-600' : 'bg-line')}>
        <span className={cx('absolute top-0.5 size-5 rounded-full bg-white shadow transition-all', on ? 'start-[1.375rem]' : 'start-0.5')} />
      </span>
      <span className="text-[11px] text-muted sm:hidden" aria-hidden>{short}</span>
    </label>
  );
}

/** Sign out of every device (a lost phone, a shared computer). */
export function SessionsCard() {
  const { logoutAll } = useSession();
  const navigate = useNavigate();
  const m = useMutation({ mutationFn: logoutAll, onSuccess: () => navigate('/login', { replace: true }) });
  return (
    <Card className="mt-6">
      <div className="flex flex-wrap items-start gap-4">
        <MonitorSmartphone className="size-6 shrink-0 text-brand-700 dark:text-brand-300" aria-hidden />
        <div className="min-w-0 flex-1">
          <h2 className="text-lg font-semibold">{tr('الأجهزة والجلسات')}</h2>
          <p className="mt-1 max-w-2xl text-sm text-ink-2">{tr('نسيت حسابك مفتوحاً على جهاز آخر، أو فقدت جوالك؟ اخرج من كل الأجهزة دفعة واحدة، وهذا الجهاز معها.')}</p>
          {m.isError && <p className="mt-2 text-sm text-red-600" role="alert">{errorText(m.error)}</p>}
        </div>
        <Button variant="secondary" loading={m.isPending}
          onClick={() => { if (confirm(tr('تسجيل الخروج من كل الأجهزة؟ ستحتاج إلى تسجيل الدخول من جديد.'))) m.mutate(); }}>
          <LogOut className="size-4" />{' '}{tr('الخروج من كل الأجهزة')}
        </Button>
      </div>
    </Card>
  );
}

/** SPEC page 23: delete the account (password + explicit acknowledgement). */
export function DeleteAccountCard() {
  const [open, setOpen] = useState(false);
  return (
    <Card className="mt-6 border-red-200 dark:border-red-900/60">
      <div className="flex flex-wrap items-start gap-4">
        <TriangleAlert className="size-6 shrink-0 text-red-600" aria-hidden />
        <div className="min-w-0 flex-1">
          <h2 className="text-lg font-semibold">{t('profile.dangerTitle')}</h2>
          <p className="mt-1 max-w-2xl text-sm text-ink-2">{t('profile.dangerText')}</p>
        </div>
        <Button variant="danger" onClick={() => setOpen(true)}>{t('profile.deleteButton')}</Button>
      </div>
      {open && <DeleteModal onClose={() => setOpen(false)} />}
    </Card>
  );
}

function DeleteModal({ onClose }: { onClose: () => void }) {
  const { setUser } = useSession();
  const navigate = useNavigate();
  const [password, setPassword] = useState('');
  const [understood, setUnderstood] = useState(false);
  const remove = useMutation({
    mutationFn: () => post('/auth/delete-account', { password }),
    onSuccess: () => { setUser(null); navigate('/', { replace: true }); },
  });
  return (
    <Modal title={t('profile.deleteConfirmTitle')} onClose={onClose}>
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); remove.mutate(); }}>
        <p className="text-sm text-ink-2">{t('profile.deleteConfirmText')}</p>
        <PasswordField label={t('auth.password')} autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" className="size-4 accent-red-600" checked={understood} onChange={(e) => setUnderstood(e.target.checked)} />
          {t('profile.deleteUnderstand')}
        </label>
        {remove.isError && <Alert tone="error">{errorText(remove.error)}</Alert>}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>{t('common.cancel')}</Button>
          <Button type="submit" variant="danger" loading={remove.isPending} disabled={!password || !understood}>{t('profile.deleteFinal')}</Button>
        </div>
      </form>
    </Modal>
  );
}
