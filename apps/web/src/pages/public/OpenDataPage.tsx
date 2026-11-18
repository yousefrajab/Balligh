/**
 * Open data for humanitarian partners: the published reports and the area figures in HXL (the format
 * of OCHA's Humanitarian Data Exchange), with what is shared, what never is, and a preview.
 */
import { useQuery } from '@tanstack/react-query';
import { Building2, Database, Download, EyeOff, FileSpreadsheet, Globe2, Hash, Link2, ShieldCheck, Table2 } from 'lucide-react';
import { useState } from 'react';
import { Alert, buttonClass, cx, Spinner } from '../../components/ui';
import { get } from '../../lib/api';
import { dateFormat, errorText, numberFormat, tr } from '../../i18n';

type Preview = { headers: string[]; tags: string[]; rows: (string | number | null)[][]; total: number };
type OpenData = { generatedAt: string; reports: Preview; areas: Preview; sectors: Record<string, { code: string; name: string }> };

const SECTOR_AR: Record<string, string> = { WASH: 'المياه والصرف الصحي والنظافة', CCCM: 'تنسيق وإدارة المخيمات', MULTI: 'متعدد القطاعات' };

export function OpenDataPage() {
  const q = useQuery({ queryKey: ['public', 'open-data'], queryFn: () => get<OpenData>('/public/open-data') });
  const [tab, setTab] = useState<'reports' | 'areas'>('reports');
  const base = `${window.location.origin}/api/v1/public/open-data`;

  return (
    <>
      <section className="relative overflow-hidden border-b border-line bg-surface">
        <div className="bg-dots pointer-events-none absolute inset-0 opacity-60" aria-hidden />
        <div className="relative mx-auto max-w-4xl px-4 py-14 text-center sm:px-6">
          <span className="mx-auto mb-5 flex size-14 items-center justify-center rounded-2xl bg-brand-50 text-brand-700 dark:bg-brand-900/40 dark:text-brand-300"><Globe2 className="size-7" /></span>
          <h1 className="text-4xl font-bold">{tr('البيانات المفتوحة')}</h1>
          <p className="mx-auto mt-4 max-w-2xl text-lg text-ink-2">
            {tr('بيانات البلاغات المنشورة والمناطق بصيغة HXL، اللغة المشتركة للبيانات الإنسانية التي تعتمدها منصة الأمم المتحدة HDX. تستطيع أي منظمة استخدامها مباشرة في أدواتها وخرائطها.')}
          </p>
        </div>
      </section>

      <div className="mx-auto max-w-6xl px-4 py-12 sm:px-6">
        {q.isLoading && <Spinner />}
        {q.isError && <Alert tone="error">{errorText(q.error)}</Alert>}
        {q.data && <>
          <div className="grid gap-4 md:grid-cols-2">
            <DatasetCard Icon={FileSpreadsheet} title={tr('البلاغات المنشورة')} count={q.data.reports.total}
              text={tr('بلاغ واحد في كل سطر: النوع وقطاعه الإنساني، الخطورة، الحالة، المنطقة والجهة المسؤولة، والموقع التقريبي.')}
              href={`${base}/reports.csv`} />
            <DatasetCard Icon={Building2} title={tr('المناطق حسب القطاع')} count={q.data.areas.total}
              text={tr('لكل منطقة وقطاع: عدد البلاغات المنشورة والمفتوحة والمحلولة، ومستوى الخطر الصحي هذا الأسبوع.')}
              href={`${base}/areas.csv`} />
          </div>
          <p className="mt-3 text-center text-xs text-muted">{tr('تُحدَّث كل 5 دقائق · آخر تحديث')}{' '}{dateFormat.format(new Date(q.data.generatedAt))}</p>

          <div className="mt-10 grid gap-4 md:grid-cols-2">
            <div className="rounded-card border border-emerald-200 bg-emerald-50/60 p-5 dark:border-emerald-900/50 dark:bg-emerald-950/20">
              <h2 className="flex items-center gap-2 font-semibold"><ShieldCheck className="size-5 text-emerald-600" />{tr('ما الذي ننشره')}</h2>
              <ul className="mt-3 list-disc space-y-1.5 ps-5 text-sm text-ink-2">
                <li>{tr('البلاغات التي راجعها مختص ونشرها فقط (موثّق، قيد المعالجة، تم الحل).')}</li>
                <li>{tr('نوع المشكلة وقطاعها الإنساني، والخطورة، والحالة، والمنطقة.')}</li>
                <li>{tr('أعداد مجمّعة لكل منطقة، ومستوى خطرها الصحي.')}</li>
              </ul>
            </div>
            <div className="rounded-card border border-line bg-surface p-5">
              <h2 className="flex items-center gap-2 font-semibold"><EyeOff className="size-5 text-signal-600" />{tr('ما الذي لا ننشره أبداً')}</h2>
              <ul className="mt-3 list-disc space-y-1.5 ps-5 text-sm text-ink-2">
                <li>{tr('هوية المُبلّغ: لا اسم ولا بريد ولا هاتف.')}</li>
                <li>{tr('الموقع الدقيق: الإحداثيات مقرّبة لـ 100 متر، و250 متراً في المخيمات.')}</li>
                <li>{tr('الوصف والصور والرسائل، والبلاغات غير المراجَعة أو المرفوضة.')}</li>
                <li>{tr('الوقت الدقيق: التواريخ مقرّبة للساعة، ولا يظهر البلاغ إلا بعد مهلة.')}</li>
              </ul>
            </div>
          </div>

          <section className="mt-10 overflow-hidden rounded-card border border-line bg-surface shadow-card">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-3">
              <h2 className="flex items-center gap-2 font-semibold"><Table2 className="size-5 text-brand-600" />{tr('معاينة')}</h2>
              <div className="flex rounded-xl bg-surface-2 p-1 text-sm" role="tablist">
                {(['reports', 'areas'] as const).map((k) => (
                  <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k)}
                    className={cx('rounded-lg px-3 py-1.5 font-medium', tab === k ? 'bg-surface shadow-sm' : 'text-ink-2')}>
                    {k === 'reports' ? tr('البلاغات') : tr('المناطق')}
                  </button>
                ))}
              </div>
            </div>
            <PreviewTable data={q.data[tab]} />
            <p className="flex items-center gap-1.5 border-t border-line px-5 py-2.5 text-xs text-muted"><Hash className="size-3.5" />
              {tr('السطر الثاني هو وسوم HXL: تخبر أي أداة إنسانية بمعنى كل عمود دون شرح.')}</p>
          </section>

          <div className="mt-10 grid gap-6 lg:grid-cols-2">
            <section className="min-w-0 rounded-card border border-line bg-surface p-5">
              <h2 className="mb-3 flex items-center gap-2 font-semibold"><Database className="size-5 text-brand-600" />{tr('القطاعات الإنسانية')}</h2>
              <p className="mb-3 text-sm text-ink-2">{tr('كل نوع مشكلة مربوط بالقطاع (Cluster) المسؤول عنه في نظام الأمم المتحدة للتنسيق الإنساني:')}</p>
              <ul className="space-y-2 text-sm">
                {['WASH', 'CCCM'].map((code) => (
                  <li key={code} className="rounded-lg bg-surface-2 p-3">
                    <p className="font-semibold"><span dir="ltr" className="me-2 rounded bg-brand-600 px-1.5 py-0.5 text-xs text-white">{code}</span>{SECTOR_AR[code]}</p>
                    <p className="mt-1 text-xs text-muted" dir="ltr">{Object.entries(q.data!.sectors).filter(([, s]) => s.code === code).map(([c]) => c).join(' · ')}</p>
                  </li>
                ))}
              </ul>
            </section>
            <section className="min-w-0 rounded-card border border-line bg-surface p-5">
              <h2 className="mb-3 flex items-center gap-2 font-semibold"><Link2 className="size-5 text-brand-600" />{tr('للمطورين والمنظمات')}</h2>
              <p className="text-sm text-ink-2">{tr('الروابط ثابتة ومتاحة لأي موقع، فتستطيع لوحات المنظمات وأداة HXL Proxy قراءتها مباشرة:')}</p>
              <pre className="mt-3 overflow-x-auto rounded-lg bg-surface-2 p-3 text-xs leading-6" dir="ltr">{`${base}/reports.csv\n${base}/areas.csv`}</pre>
              <p className="mt-3 text-sm text-ink-2">{tr('الترخيص: نشر حر مع ذكر المصدر «بلّغ» (CC BY 4.0).')}</p>
            </section>
          </div>
        </>}
      </div>
    </>
  );
}

function DatasetCard({ Icon, title, count, text, href }: { Icon: typeof FileSpreadsheet; title: string; count: number; text: string; href: string }) {
  return (
    <article className="flex flex-col rounded-card border border-line bg-surface p-6 shadow-card">
      <div className="flex items-start gap-4">
        <span className="flex size-12 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-700 dark:bg-brand-900/40 dark:text-brand-300"><Icon className="size-6" /></span>
        <div className="min-w-0">
          <h2 className="text-lg font-semibold">{title}</h2>
          <p className="text-sm text-muted">{tr('{0} سطر', numberFormat.format(count))} · CSV + HXL</p>
        </div>
      </div>
      <p className="mt-3 flex-1 text-sm leading-6 text-ink-2">{text}</p>
      <a href={href} download className={cx(buttonClass('primary'), 'mt-5 self-start')}><Download className="size-4" />{' '}{tr('تنزيل CSV')}</a>
    </article>
  );
}

function PreviewTable({ data }: { data: Preview }) {
  return (
    <div className="relative overflow-x-auto">
      <table className="w-full text-xs" dir="ltr">
        <thead>
          <tr className="bg-surface-2">{data.headers.map((h) => <th key={h} className="whitespace-nowrap px-3 py-2 text-start font-semibold">{h}</th>)}</tr>
          <tr className="bg-brand-50/70 dark:bg-brand-900/20">{data.tags.map((t) => <td key={t} className="whitespace-nowrap px-3 py-1.5 font-mono text-brand-700 dark:text-brand-300">{t}</td>)}</tr>
        </thead>
        <tbody className="divide-y divide-line">
          {data.rows.map((r, i) => (
            <tr key={i}>{r.map((c, j) => <td key={j} className="whitespace-nowrap px-3 py-1.5" dir="auto">{c === null ? '—' : String(c).replace(/T(\d\d:\d\d):00\.000Z$/, ' $1')}</td>)}</tr>
          ))}
        </tbody>
      </table>
      {data.rows.length === 0 && <p className="px-5 py-6 text-center text-sm text-muted">{tr('لا بيانات منشورة بعد.')}</p>}
    </div>
  );
}
