import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Building2, CheckCircle2 } from 'lucide-react';
import { Link, useSearchParams } from 'react-router';
import { useSession } from '../../auth/session';
import { Alert, Button, buttonClass, Spinner } from '../../components/ui';
import { get, post } from '../../lib/api';
import { errorText, t, tr } from '../../i18n';

type Info = { organization: { name: string; type: string }; role: 'REVIEWER' | 'ORG_ADMIN'; emailHint: string; hasAccount: boolean };

/** Accepting an organization invitation from the emailed link. */
export function InvitePage() {
  const [params] = useSearchParams();
  const token = params.get('token') ?? '';
  const session = useSession();
  const qc = useQueryClient();
  const here = `/invite?token=${encodeURIComponent(token)}`;
  const info = useQuery({ queryKey: ['invitation', token], queryFn: () => get<Info>(`/invitations/${token}`), enabled: token.length > 0, retry: false });
  const accept = useMutation({
    mutationFn: () => post<{ organization: string }>(`/invitations/${token}/accept`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['auth', 'me'] }),
  });

  if (!token) return <Alert tone="error">{t('invitations.invalid')}</Alert>;
  if (info.isLoading || session.loading) return <Spinner />;
  if (info.isError) return <Alert tone="error">{errorText(info.error)}</Alert>;
  const d = info.data!;

  if (accept.isSuccess) {
    return (
      <div className="text-center">
        <CheckCircle2 className="mx-auto size-14 text-emerald-600" />
        <h1 className="mt-4 text-2xl font-bold">{tr('أهلاً بك في')}{' '}{d.organization.name}</h1>
        <p className="mt-2 text-ink-2">{tr('أصبحت')}{' '}{t(`roles.${d.role}`)}{tr('. أدوات المراجعة تظهر الآن في القائمة الجانبية.')}</p>
        <Link to={d.role === 'ORG_ADMIN' ? '/app' : '/app/review'} className={`${buttonClass('primary')} mt-6`}>{tr('ابدأ الآن')}</Link>
      </div>
    );
  }

  return (
    <div>
      <span className="flex size-14 items-center justify-center rounded-2xl bg-brand-50 text-brand-700 dark:bg-brand-900/40 dark:text-brand-300"><Building2 className="size-7" /></span>
      <h1 className="mt-4 text-2xl font-bold">{tr('دعوة للانضمام إلى')}{' '}{d.organization.name}</h1>
      <p className="mt-2 text-ink-2">
        {t(`orgTypes.${d.organization.type}`)}{' '}{tr('· بدور')}{' '}<b>{t(`roles.${d.role}`)}</b>{tr('. الدعوة مرسلة إلى')}{' '}<span dir="ltr" className="font-medium">{d.emailHint}</span>.
      </p>

      <div className="mt-6 space-y-3">
        {session.user ? (
          <>
            <p className="text-sm text-muted">{tr('أنت مسجّل الدخول باسم')}{' '}{session.user.name} (<span dir="ltr">{session.user.email}</span>).</p>
            {accept.isError && <Alert tone="error">{errorText(accept.error)}</Alert>}
            <Button block size="lg" loading={accept.isPending} onClick={() => accept.mutate()}>{tr('قبول الدعوة')}</Button>
            {accept.isError && (
              <Button block variant="secondary" onClick={async () => { await session.logout(); }}>{tr('تسجيل الخروج والدخول بحساب آخر')}</Button>
            )}
          </>
        ) : d.hasAccount ? (
          <Link to={`/login?next=${encodeURIComponent(here)}`} className={buttonClass('primary', 'lg', true)}>{tr('سجّل الدخول لقبول الدعوة')}</Link>
        ) : (
          <>
            <Link to={`/register?next=${encodeURIComponent(here)}`} className={buttonClass('primary', 'lg', true)}>{tr('أنشئ حساباً بالبريد المدعو')}</Link>
            <Link to={`/login?next=${encodeURIComponent(here)}`} className={buttonClass('secondary', 'md', true)}>{tr('لدي حساب بالفعل')}</Link>
          </>
        )}
      </div>
    </div>
  );
}
