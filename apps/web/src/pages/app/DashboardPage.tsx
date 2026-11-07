import type { ReportStatus } from '@balligh/shared';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Camera, CheckCircle2, ClipboardCheck, FileText, Hourglass, Map, PlusCircle } from 'lucide-react';
import { Link } from 'react-router';
import { useSession } from '../../auth/session';
import { ReportCard } from '../../components/report';
import { Alert, Button, buttonClass, Card, cx, PageHeader } from '../../components/ui';
import { get, post } from '../../lib/api';
import type { Report } from '../../lib/reports';
import { errorText, numberFormat, t } from '../../i18n';

type Mine = { reports: Report[]; total: number; countsByStatus: Partial<Record<ReportStatus, number>> };

/** Home of the signed-in area: my numbers, latest reports, shortcuts. Reviewer/admin widgets arrive in phases 2 and 4. */
export function DashboardPage() {
  const session = useSession();
  const user = session.user!;
  const mine = useQuery({ queryKey: ['reports', 'mine', 'dashboard'], queryFn: () => get<Mine>('/reports/mine?pageSize=3') });
  const c = mine.data?.countsByStatus ?? {};
  const open = (c.NEW ?? 0) + (c.UNDER_REVIEW ?? 0);
  const done = (c.VERIFIED ?? 0) + (c.CLOSED ?? 0);

  const subtitle = session.isAdmin ? t('dashboard.adminSubtitle') : session.isReviewer ? t('dashboard.reviewerSubtitle') : t('dashboard.citizenSubtitle');

  return (
    <>
      <PageHeader title={t('dashboard.hello', { name: user.name })} subtitle={subtitle}
        actions={<Link to="/app/reports/new" className={buttonClass('primary')}><PlusCircle className="size-5" /> بلاغ جديد</Link>} />
      {!user.emailVerified && <div className="mb-6"><VerifyBanner /></div>}

      <div className="grid gap-4 sm:grid-cols-3">
        <Stat Icon={FileText} label="كل بلاغاتي" value={mine.data?.total} to="/app/reports" />
        <Stat Icon={Hourglass} label="قيد المتابعة" value={mine.data ? open : undefined} to="/app/reports?status=NEW" tone="amber" />
        <Stat Icon={CheckCircle2} label="موثّقة أو مغلقة" value={mine.data ? done : undefined} to="/app/reports?status=VERIFIED" tone="emerald" />
      </div>

      <div className="mt-8 flex items-center justify-between">
        <h2 className="text-xl font-semibold">آخر بلاغاتي</h2>
        {!!mine.data?.total && <Link to="/app/reports" className="text-sm font-medium text-brand-700 dark:text-brand-300">عرض الكل</Link>}
      </div>
      {mine.isError && <Alert tone="error">{errorText(mine.error)}</Alert>}
      {mine.data && mine.data.total === 0 ? (
        <Card className="mt-4 flex flex-col items-center py-12 text-center">
          <Camera className="size-12 text-brand-600" />
          <p className="mt-4 text-lg font-semibold">شاهدت مشكلة في حيّك؟</p>
          <p className="mt-1 text-ink-2">صوّرها وحدّد مكانها، ونحن نتكفّل بالباقي.</p>
          <Link to="/app/reports/new" className={cx(buttonClass('primary'), 'mt-5')}>أرسل بلاغك الأول</Link>
        </Card>
      ) : (
        <div className="mt-4 grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
          {mine.data?.reports.map((r) => <ReportCard key={r.id} report={r} to={`/app/reports/${r.id}`} />)}
        </div>
      )}

      <div className="mt-8 grid gap-4 sm:grid-cols-2">
        <Shortcut to="/map" Icon={Map} title="الخريطة العامة" text="شاهد البلاغات الموثّقة في منطقتك." />
        {session.isReviewer && <Shortcut to="/app" Icon={ClipboardCheck} title="المراجعة" text="أدوات مراجعة البلاغات تصل في المرحلة القادمة." />}
      </div>
    </>
  );
}

function Stat({ Icon, label, value, to, tone = 'brand' }: { Icon: typeof FileText; label: string; value?: number; to: string; tone?: 'brand' | 'amber' | 'emerald' }) {
  const tones = {
    brand: 'bg-brand-50 text-brand-700 dark:bg-brand-900/40 dark:text-brand-300',
    amber: 'bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300',
    emerald: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300',
  };
  return (
    <Link to={to} className="flex items-center gap-4 rounded-card border border-line bg-surface p-5 transition hover:border-brand-300 hover:shadow-sm">
      <span className={cx('flex size-12 items-center justify-center rounded-xl', tones[tone])}><Icon className="size-6" /></span>
      <span>
        <span className="block text-sm text-muted">{label}</span>
        <span className="block text-2xl font-bold tabular-nums">{value === undefined ? '—' : numberFormat.format(value)}</span>
      </span>
    </Link>
  );
}

function Shortcut({ to, Icon, title, text }: { to: string; Icon: typeof Map; title: string; text: string }) {
  return (
    <Link to={to} className="flex items-start gap-4 rounded-card border border-line bg-surface p-5 hover:border-brand-300">
      <Icon className="size-7 shrink-0 text-brand-600 dark:text-brand-400" />
      <span><span className="block font-semibold">{title}</span><span className="block text-sm text-ink-2">{text}</span></span>
    </Link>
  );
}

function VerifyBanner() {
  const resend = useMutation({ mutationFn: () => post('/auth/resend-verification') });
  return (
    <Alert tone="info">
      <div className="flex flex-wrap items-center gap-3">
        <span>{resend.isSuccess ? t('auth.resent') : t('auth.verifyBanner')}</span>
        {!resend.isSuccess && <Button size="sm" variant="secondary" loading={resend.isPending} onClick={() => resend.mutate()}>{t('auth.resend')}</Button>}
        {resend.isError && <span className="text-red-600">{errorText(resend.error)}</span>}
      </div>
    </Alert>
  );
}
