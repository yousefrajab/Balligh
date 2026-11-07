import { useMutation } from '@tanstack/react-query';
import { Building2, Camera, ClipboardCheck, Construction, ShieldCheck } from 'lucide-react';
import { useSession } from '../../auth/session';
import { Alert, Button, Card, PageHeader } from '../../components/ui';
import { post } from '../../lib/api';
import { errorText, t } from '../../i18n';

/** Home of the signed-in area. Content depends on the role; report widgets arrive in phase 1. */
export function DashboardPage() {
  const session = useSession();
  const user = session.user!;
  const subtitle = session.isAdmin
    ? t('dashboard.adminSubtitle')
    : session.isReviewer
      ? t('dashboard.reviewerSubtitle')
      : t('dashboard.citizenSubtitle');

  return (
    <>
      <PageHeader title={t('dashboard.hello', { name: user.name })} subtitle={subtitle} />
      {!user.emailVerified && <VerifyBanner />}

      <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <RoleCard Icon={Camera} title={t('roles.USER')} text="إرسال البلاغات بالصور والموقع ومتابعة حالتها." active />
        <RoleCard Icon={ClipboardCheck} title={t('roles.REVIEWER')} text="مراجعة بلاغات مناطق المنظمة وتوثيقها." active={session.isReviewer} />
        <RoleCard Icon={Building2} title={t('roles.ORG_ADMIN')} text="إدارة أعضاء المنظمة ومناطقها وتقاريرها." active={session.isOrgAdmin} />
        {session.isAdmin && <RoleCard Icon={ShieldCheck} title={t('roles.ADMIN')} text="إدارة المنصة بالكامل." active />}
      </div>

      <Card className="mt-6">
        <div className="flex items-start gap-4">
          <Construction className="size-8 shrink-0 text-brand-600" />
          <div>
            <h2 className="text-lg font-semibold">{t('dashboard.nextStep')}</h2>
            <p className="mt-1 text-ink-2">{t('dashboard.nextStepText')}</p>
          </div>
        </div>
      </Card>
    </>
  );
}

function RoleCard({ Icon, title, text, active }: { Icon: typeof Camera; title: string; text: string; active: boolean }) {
  return (
    <div className={`rounded-card border p-5 ${active ? 'border-brand-200 bg-surface dark:border-brand-800' : 'border-line bg-surface opacity-50'}`}>
      <Icon className="mb-3 size-7 text-brand-600 dark:text-brand-400" />
      <h3 className="font-semibold">{title}</h3>
      <p className="mt-1 text-sm text-ink-2">{text}</p>
    </div>
  );
}

function VerifyBanner() {
  const resend = useMutation({ mutationFn: () => post('/auth/resend-verification') });
  return (
    <Alert tone="info">
      <div className="flex flex-wrap items-center gap-3">
        <span>{resend.isSuccess ? t('auth.resent') : t('auth.verifyBanner')}</span>
        {!resend.isSuccess && (
          <Button size="sm" variant="secondary" loading={resend.isPending} onClick={() => resend.mutate()}>{t('auth.resend')}</Button>
        )}
        {resend.isError && <span className="text-red-600">{errorText(resend.error)}</span>}
      </div>
    </Alert>
  );
}
