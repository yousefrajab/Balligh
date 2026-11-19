import { REPORT_STAGES, REPORT_STATUSES, type ReportStage, type ReportStatus } from '@balligh/shared';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Camera, CheckCircle2, ClipboardCheck, FileText, Hourglass, Map, PlusCircle, Wrench } from 'lucide-react';
import { Link } from 'react-router';
import { useSession } from '../../auth/session';
import { ReportCard } from '../../components/report';
import { DonutChart } from '../../components/charts';
import { ReviewerPanel } from './ReviewerPanel';
import { EmptyArt } from '../../components/illustrations';
import { Alert, Button, buttonClass, Card, cx, PageHeader } from '../../components/ui';
import { get, post } from '../../lib/api';
import { STATUS_HEX, type Report } from '../../lib/reports';
import { errorText, numberFormat, t, tr } from '../../i18n';

type Mine = { reports: Report[]; total: number; countsByStatus: Partial<Record<ReportStatus, number>> };

/** Home of the signed-in area: my numbers, latest reports, shortcuts. Reviewers also get their queue numbers and the most urgent open reports. */
export function DashboardPage() {
  const session = useSession();
  const user = session.user!;
  const mine = useQuery({ queryKey: ['reports', 'mine', 'dashboard'], queryFn: () => get<Mine>('/reports/mine?pageSize=3') });
  const c = mine.data?.countsByStatus ?? {};
  // One number per stage, never overlapping; each opens exactly its reports.
  const stage = (k: ReportStage) => (mine.data ? REPORT_STAGES[k].reduce((n, st) => n + (c[st] ?? 0), 0) : undefined);

  const subtitle = session.isAdmin ? t('dashboard.adminSubtitle') : session.isReviewer ? t('dashboard.reviewerSubtitle') : t('dashboard.citizenSubtitle');

  return (
    <>
      <PageHeader title={t('dashboard.hello', { name: user.name })} subtitle={subtitle}
        actions={<Link to="/app/reports/new" className={buttonClass('primary')}><PlusCircle className="size-5" />{' '}{tr('بلاغ جديد')}</Link>} />
      {!user.emailVerified && <div className="mb-6"><VerifyBanner /></div>}
      {session.isReviewer && <ReviewerPanel />}

      {!(session.isReviewer && mine.data?.total === 0) && <>
      <div className={cx('grid gap-4', !!mine.data?.total && 'lg:grid-cols-[1fr_1.1fr]')}>
        <div className="grid grid-cols-2 content-start gap-3 sm:gap-4">
          <Stat Icon={FileText} label={tr('كل بلاغاتي')} value={mine.data?.total} to="/app/reports" />
          <Stat Icon={Hourglass} label={tr('بانتظار المراجعة')} value={stage('waiting')} to="/app/reports?stage=waiting" tone="amber" />
          <Stat Icon={Wrench} label={tr('قيد المعالجة')} value={stage('working')} to="/app/reports?stage=working" tone="brand" />
          <Stat Icon={CheckCircle2} label={tr('تم حلّها')} value={stage('resolved')} to="/app/reports?stage=resolved" tone="emerald" />
        </div>
        {!!mine.data?.total && (
          <Card>
            <DonutChart title={tr('بلاغاتي حسب الحالة')} centerLabel={tr('بلاغ')}
              slices={REPORT_STATUSES.filter((st) => c[st]).map((st) => ({ key: st, label: t(`status.${st}`), value: c[st] ?? 0, color: STATUS_HEX[st] }))} />
          </Card>
        )}
      </div>

      <div className="mt-8 flex items-center justify-between">
        <h2 className="text-xl font-semibold">{tr('آخر بلاغاتي')}</h2>
        {!!mine.data?.total && <Link to="/app/reports" className="text-sm font-medium text-brand-700 dark:text-brand-300">{tr('عرض الكل')}</Link>}
      </div>
      {mine.isError && <Alert tone="error">{errorText(mine.error)}</Alert>}
      {mine.data && mine.data.total === 0 ? (
        <Card className="mt-4 flex flex-col items-center py-12 text-center">
          <EmptyArt Icon={Camera} />
          <p className="mt-4 text-lg font-semibold">{tr('شاهدت مشكلة في حيّك؟')}</p>
          <p className="mt-1 text-ink-2">{tr('صوّرها وحدّد مكانها، ونحن نتكفّل بالباقي.')}</p>
          <Link to="/app/reports/new" className={cx(buttonClass('primary'), 'mt-5')}>{tr('أرسل بلاغك الأول')}</Link>
        </Card>
      ) : (
        <div className="mt-4 grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
          {mine.data?.reports.map((r) => <ReportCard key={r.id} report={r} to={`/app/reports/${r.id}`} />)}
        </div>
      )}
      </>}

      <div className="mt-8 grid gap-4 sm:grid-cols-2">
        <Shortcut to="/map" Icon={Map} title={tr('الخريطة العامة')} text={tr('شاهد البلاغات الموثّقة في منطقتك.')} />
        {session.isReviewer && <Shortcut to="/app/review" Icon={ClipboardCheck} title={tr('قائمة المراجعة')} text={tr('كل بلاغات مناطقك مرتبة حسب الأولوية.')} />}
      </div>
    </>
  );
}

function Stat({ Icon, label, value, to, tone = 'brand' }: { Icon: typeof FileText; label: string; value?: number; to: string; tone?: 'brand' | 'amber' | 'emerald' | 'red' }) {
  const tones = {
    red: 'bg-red-50 text-red-700 dark:bg-red-950/40 dark:text-red-300',
    brand: 'bg-brand-50 text-brand-700 dark:bg-brand-900/40 dark:text-brand-300',
    amber: 'bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300',
    emerald: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300',
  };
  return (
    <Link to={to} className="flex flex-col items-start gap-2 rounded-card border border-line bg-surface p-4 shadow-card transition hover:-translate-y-0.5 hover:shadow-lift sm:flex-row sm:items-center sm:gap-4 sm:p-5">
      <span className={cx('flex size-10 shrink-0 items-center justify-center rounded-xl sm:size-12', tones[tone])}><Icon className="size-5 sm:size-6" /></span>
      <span>
        <span className="block text-sm text-muted">{label}</span>
        <span className="block text-2xl font-bold tabular-nums">{value === undefined ? '—' : numberFormat.format(value)}</span>
      </span>
    </Link>
  );
}

function Shortcut({ to, Icon, title, text }: { to: string; Icon: typeof Map; title: string; text: string }) {
  return (
    <Link to={to} className="flex items-start gap-4 rounded-card border border-line bg-surface p-5 shadow-card transition hover:-translate-y-0.5 hover:shadow-lift">
      <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-700 dark:bg-brand-900/40 dark:text-brand-300"><Icon className="size-6" /></span>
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
