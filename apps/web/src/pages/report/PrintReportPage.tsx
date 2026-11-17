/**
 * The printable report: A4 pages laid out like a real document (cover, findings in words, illustrated
 * charts, tables, a reading guide), opened in its own tab and saved as PDF from the browser's print
 * dialog. Always on white, whatever the app theme, with page numbers in the footer.
 */
import type { ReportStatus, Severity } from '@balligh/shared';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowLeft, ArrowRight, Bot, CheckCircle2, Clock, FileSpreadsheet, Inbox, type LucideIcon, Printer, ShieldX, Star, Timer, Users,
} from 'lucide-react';
import { useEffect, type ReactNode } from 'react';
import { Link, useParams, useSearchParams } from 'react-router';
import { BrandMark } from '../../components/brand';
import { hours, type Analytics } from '../../components/analytics';
import { Alert, buttonClass, Spinner } from '../../components/ui';
import { get } from '../../lib/api';
import type { AdminOrganization } from '../../lib/admin';
import { categoryName, dateFormat, errorText, LOCALE, numberFormat, t, tr } from '../../i18n';

// One fixed palette for paper (the same hues as the Excel file).
const STATUS_COLOR: Record<ReportStatus, string> = {
  NEW: '#0EA5E9', UNDER_REVIEW: '#F59E0B', VERIFIED: '#10B981', IN_PROGRESS: '#0D9488', CLOSED: '#64748B', REJECTED: '#EF4444', DUPLICATE: '#8B5CF6',
};
const SEVERITY_COLOR: Record<Severity, string> = { CRITICAL: '#B91C1C', HIGH: '#EA580C', MEDIUM: '#D97706', LOW: '#65A30D' };
const GREEN = '#16804C';
const BLUE = '#2A78D6';
const STATUSES: ReportStatus[] = ['NEW', 'UNDER_REVIEW', 'VERIFIED', 'IN_PROGRESS', 'CLOSED', 'REJECTED', 'DUPLICATE'];
const SEVERITIES: Severity[] = ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW'];

const num = (v: number) => numberFormat.format(v);
const pctOf = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);
const fmtDay = new Intl.DateTimeFormat(LOCALE, { day: 'numeric', month: 'short' });
const fmtMonth = new Intl.DateTimeFormat(LOCALE, { month: 'short', year: 'numeric' });
const axisLabel = (start: string, bucket: 'day' | 'week' | 'month') => (bucket === 'month' ? fmtMonth : fmtDay).format(new Date(`${start}T00:00:00`));
const pct = (v: number | null) => (v === null ? '—' : `${num(Math.round(v))}%`);

// ───────── Routes ─────────

function useRangeQuery() {
  const [params] = useSearchParams();
  const q = new URLSearchParams();
  for (const k of ['from', 'to']) { const v = params.get(k); if (v) q.set(k, v); }
  return q.toString();
}

export function OrgPrintReport() {
  const { orgId = '' } = useParams();
  const range = useRangeQuery();
  const data = useQuery({ queryKey: ['org', orgId, 'analytics', range], queryFn: () => get<Analytics>(`/org/${orgId}/analytics?${range}`) });
  const org = useQuery({ queryKey: ['org', orgId, 'dashboard'], queryFn: () => get<{ organization: { name: string } }>(`/org/${orgId}`) });
  return (
    <ReportShell data={data.data} error={data.error} name={org.data?.organization.name} staff
      back={`/app/org/${orgId}/reports?${range}`} xlsx={`/api/v1/org/${orgId}/export.xlsx?${range}`} />
  );
}

export function AdminPrintReport() {
  const [params] = useSearchParams();
  const orgId = params.get('orgId') ?? '';
  const range = useRangeQuery();
  const query = `${range}${orgId ? `&orgId=${orgId}` : ''}`;
  const data = useQuery({ queryKey: ['admin', 'analytics', query], queryFn: () => get<Analytics>(`/admin/analytics?${query}`) });
  const orgs = useQuery({ queryKey: ['admin', 'organizations'], queryFn: () => get<{ organizations: AdminOrganization[] }>('/admin/organizations'), enabled: !!orgId });
  const name = orgId ? orgs.data?.organizations.find((o) => String(o.id) === orgId)?.name : tr('منصة بلّغ (كل الجهات)');
  return <ReportShell data={data.data} error={data.error} name={name} staff showOrganization={!orgId} back={`/app/admin/analytics?${query}`} xlsx={`/api/v1/admin/export.xlsx?${query}`} />;
}

export function StatsPrintReport() {
  const range = useRangeQuery();
  const data = useQuery({ queryKey: ['public', 'stats', range], queryFn: () => get<Analytics & { received: number }>(`/public/stats?${range}`) });
  return <ReportShell data={data.data} error={data.error} name={tr('إحصائيات بلّغ العامة')} back={`/stats?${range}`} />;
}

// ───────── Shell: toolbar + pages ─────────

function ReportShell({ data, error, name, staff = false, showOrganization = false, back, xlsx }: {
  data?: Analytics; error: unknown; name?: string; staff?: boolean; showOrganization?: boolean; back: string; xlsx?: string;
}) {
  // Paper is white: drop the dark theme while this page is open.
  useEffect(() => {
    const root = document.documentElement;
    const wasDark = root.classList.contains('dark');
    root.classList.remove('dark');
    return () => { if (wasDark) root.classList.add('dark'); };
  }, []);
  const title = staff ? tr('تقرير {0}', name ?? '…') : (name ?? '');
  // The report's name in the tab (and as the PDF's file name); the site's own title comes back on leaving.
  useEffect(() => {
    if (!data || !name) return;
    const before = document.title;
    document.title = `${title} · ${tr('بلّغ')}`;
    return () => { document.title = before; };
  }, [data, name, title]);

  return (
    <div className="report-root min-h-dvh bg-[#e9e6dd] pb-16 text-[#1f2a24]">
      <div className="no-print sticky top-0 z-10 border-b border-black/10 bg-white/90 backdrop-blur">
        <div className="mx-auto flex max-w-[210mm] flex-wrap items-center gap-2 px-4 py-3">
          <Link to={back} className={buttonClass('ghost', 'sm')}><ArrowRight className="flip-ltr size-4" />{' '}{tr('رجوع')}</Link>
          <span className="flex-1" />
          {xlsx && <a href={xlsx} download className={buttonClass('secondary', 'sm')}><FileSpreadsheet className="size-4" />{' '}{tr('تنزيل Excel')}</a>}
          <button type="button" disabled={!data} onClick={() => window.print()} className={buttonClass('primary', 'sm')}><Printer className="size-4" />{' '}{tr('طباعة / حفظ PDF')}</button>
        </div>
        <p className="mx-auto max-w-[210mm] px-4 pb-2 text-xs text-[#5b6660]">{tr('لحفظه ملف PDF: اضغط «طباعة»، ثم اختر «حفظ كـ PDF» بدل الطابعة.')}</p>
      </div>
      {!!error && <div className="mx-auto mt-6 max-w-[210mm] px-4"><Alert tone="error">{errorText(error)}</Alert></div>}
      {!data && !error && <div className="py-24"><Spinner /></div>}
      {data && <ReportDocument data={data} title={title} staff={staff} showOrganization={showOrganization} />}
    </div>
  );
}

// ───────── The document ─────────

function ReportDocument({ data: a, title, staff, showOrganization }: { data: Analytics; title: string; staff: boolean; showOrganization: boolean }) {
  const period = `${dateFormat.format(new Date(a.range.from))} – ${dateFormat.format(new Date(a.range.to))}`;
  const statusTotal = STATUSES.reduce((s, k) => s + a.byStatus[k], 0);
  const findings = useFindings(a, staff);

  return (
    <div className="space-y-6 pt-6 print:space-y-0 print:pt-0">
      {/* ── Page 1: cover and summary ── */}
      <Page n={1} title={title} period={period}>
        <div className="-mx-[14mm] -mt-[14mm] mb-6 bg-[#1c4f39] px-[14mm] pt-[12mm] pb-[9mm] text-white print:mx-0 print:mt-0 print:rounded-xl print:px-6 print:py-6">
          <div className="flex items-center gap-2 text-sm text-white/80"><BrandMark className="size-7" />{' '}{tr('منصة بلّغ · تقرير مولَّد في')}{' '}{dateFormat.format(new Date())}</div>
          <h1 className="mt-4 text-[26px] font-bold leading-tight">{title}</h1>
          <p className="mt-1 text-white/85">{tr('الفترة:')}{' '}{period}</p>
        </div>

        <Section title={tr('الأرقام الأساسية')}>
          <div className="grid grid-cols-4 gap-2.5">
            <Kpi Icon={Inbox} value={num(a.totals.received)} label={staff ? tr('بلاغات وصلت') : tr('بلاغات منشورة')} />
            {staff
              ? <Kpi Icon={Clock} value={num(a.totals.open)} label={tr('بانتظار المراجعة')} tone="#B45309" />
              : <Kpi Icon={CheckCircle2} value={num(a.byStatus.VERIFIED)} label={tr('موثّقة')} />}
            <Kpi Icon={CheckCircle2} value={num(a.totals.closed)} label={tr('حُلّت وأُغلقت')} tone={GREEN} />
            {staff
              ? <Kpi Icon={ShieldX} value={num(a.totals.rejected)} label={tr('مرفوضة')} tone="#B91C1C" />
              : <Kpi Icon={Users} value={num(a.totals.confirmations)} label={tr('تأكيد من السكان')} />}
            <Kpi Icon={Timer} value={hours(a.timing.medianHoursToReview) ?? '—'} label={tr('الوسيط حتى المراجعة')} small />
            <Kpi Icon={Timer} value={hours(a.timing.medianHoursToClose) ?? '—'} label={tr('الوسيط حتى الحل')} small />
            <Kpi Icon={CheckCircle2} value={pct(a.rates.closedOfPublished)} label={tr('نسبة الحل من المنشور')} small />
            {a.satisfaction && a.satisfaction.answers > 0
              ? <Kpi Icon={Star} value={tr('{0} من 5', a.satisfaction.avgRating === null ? '—' : num(a.satisfaction.avgRating))} label={tr('رضا المُبلّغين')} small />
              : <Kpi Icon={Users} value={num(a.totals.confirmations)} label={tr('تأكيد من السكان')} small />}
          </div>
        </Section>

        <Section title={tr('الخلاصة في سطور')}>
          <ul className="space-y-2 rounded-xl bg-[#eef5f0] p-4 text-[13.5px] leading-6">
            {findings.map((f, i) => (
              <li key={i} className="flex gap-2.5"><span className="mt-1 flex size-5 shrink-0 items-center justify-center rounded-full bg-[#1c4f39] text-[11px] font-bold text-white">{num(i + 1)}</span><span>{f}</span></li>
            ))}
          </ul>
        </Section>

        <Section title={tr('رحلة البلاغات في هذه الفترة')} note={tr('كم بلاغاً وصل إلى كل مرحلة، من الإرسال حتى تأكيد الحل.')}>
          <Funnel steps={[
            { label: staff ? tr('وصلت') : tr('نُشرت'), value: a.totals.received, color: '#94A3B8' },
            ...(staff ? [{ label: tr('رُوجعت'), value: Math.round(((a.rates.reviewedShare ?? 0) / 100) * a.totals.received), color: BLUE }] : []),
            ...(staff ? [{ label: tr('نُشرت على الخريطة'), value: a.totals.published, color: '#10B981' }] : []),
            { label: tr('حُلّت وأُغلقت'), value: a.totals.closed, color: GREEN },
            ...(a.satisfaction && a.satisfaction.answers ? [{ label: tr('أكّد المُبلّغ الحل'), value: a.satisfaction.confirmedFixed, color: '#0F5132' }] : []),
          ]} />
        </Section>
      </Page>

      {/* ── Page 2: time and status ── */}
      <Page n={2} title={title} period={period}>
        <Section title={staff ? tr('الوارد مقابل ما رُوجع') : tr('البلاغات المنشورة عبر الزمن')}
          note={staff ? tr('حين يعلو خط «وصلت» على «رُوجعت» لفترة، يتراكم العمل على الفريق.') : tr('عدد البلاغات الموثّقة في كل فترة.')}>
          <TrendChart bucket={a.range.bucket} points={a.series} staff={staff} />
        </Section>
        <Section title={tr('البلاغات حسب حالتها الآن')}>
          <div className="grid grid-cols-[220px_1fr] items-center gap-6">
            <Donut total={statusTotal} slices={STATUSES.map((s) => ({ key: s, value: a.byStatus[s], color: STATUS_COLOR[s] }))} />
            <table className="w-full text-[13px]">
              <thead><tr className="border-b-2 border-[#1c4f39] text-start text-[12px] text-[#5b6660]"><th className="py-1.5 text-start font-medium">{tr('الحالة')}</th><th className="text-center font-medium">{tr('العدد')}</th><th className="text-center font-medium">{tr('النسبة')}</th><th className="text-start font-medium">{tr('المعنى')}</th></tr></thead>
              <tbody>
                {STATUSES.filter((s) => staff || a.byStatus[s] > 0).map((s) => (
                  <tr key={s} className="border-b border-black/10">
                    <td className="py-1.5"><span className="inline-flex items-center gap-2 font-semibold"><i className="size-3 rounded-sm" style={{ background: STATUS_COLOR[s] }} />{t(`status.${s}`)}</span></td>
                    <td className="text-center tabular-nums font-semibold">{num(a.byStatus[s])}</td>
                    <td className="text-center tabular-nums text-[#5b6660]">{num(pctOf(a.byStatus[s], statusTotal))}%</td>
                    <td className="text-[12px] text-[#5b6660]">{STATUS_MEANING()[s]}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Section>
      </Page>

      {/* ── Page 3: what and where ── */}
      <Page n={3} title={title} period={period}>
        <Section title={tr('حسب نوع المشكلة')} note={tr('الشريط = عدد البلاغات؛ «حُلّت» = ما أُغلق منها بعد المعالجة.')}>
          <Bars rows={a.byCategory.map((c) => ({
            key: c.code, label: categoryName(c), value: c.count, color: c.color,
            note: tr('{0}% · {1} حُلّت', num(pctOf(c.count, a.totals.received)), num(c.closed)),
          }))} />
        </Section>
        <Section title={tr('حسب الخطورة')} note={tr('تقدير الذكاء الاصطناعي، أو تصحيح المراجع إن عدّله.')}>
          <StackBar parts={SEVERITIES.map((s) => ({ key: s, label: t(`severity.${s}`), value: a.bySeverity[s], color: SEVERITY_COLOR[s] }))} />
        </Section>
        <Section title={tr('حسب المنطقة')} note={staff ? tr('المنطقة تحدد الجهة المسؤولة. «مفتوحة» = بانتظار المراجعة.') : undefined}>
          <table className="w-full text-[13px]">
            <thead><tr className="border-b-2 border-[#1c4f39] text-[12px] text-[#5b6660]">
              <th className="py-1.5 text-start font-medium">{tr('المنطقة')}</th>
              <th className="w-[38%] text-start font-medium">{tr('البلاغات')}</th>
              {staff && <th className="text-center font-medium">{tr('مفتوحة')}</th>}
              <th className="text-center font-medium">{tr('مراجعة خلال')}</th>
            </tr></thead>
            <tbody>
              {a.byArea.slice(0, 12).map((ar) => {
                const max = Math.max(1, ...a.byArea.map((x) => x.count));
                return (
                  <tr key={ar.id ?? 'none'} className="border-b border-black/10">
                    <td className="py-1.5">
                      <b>{ar.name}</b>
                      <span className="block text-[11px] text-[#5b6660]">{[ar.type ? t(`areaTypes.${ar.type}`) : null, showOrganization ? ar.organization : null].filter(Boolean).join(' · ')}</span>
                    </td>
                    <td><span className="flex items-center gap-2"><span className="h-2.5 rounded-e bg-[#0D9488]" style={{ width: `${Math.max(3, (ar.count / max) * 100)}%` }} /><b className="tabular-nums">{num(ar.count)}</b></span></td>
                    {staff && <td className={`text-center tabular-nums ${ar.open ? 'font-bold text-[#B45309]' : 'text-[#5b6660]'}`}>{num(ar.open)}</td>}
                    <td className="text-center text-[#5b6660]">{hours(ar.medianHoursToReview) ?? '—'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {a.byArea.length === 0 && <p className="text-sm text-[#5b6660]">{tr('لا بيانات في هذه الفترة.')}</p>}
        </Section>
      </Page>

      {/* ── Page 4: team, AI, satisfaction (staff) ── */}
      {staff && (
        <Page n={4} title={title} period={period}>
          {a.reviewers && (
            <Section title={tr('نشاط المراجعين')} note={tr('كل تغيير حالة قام به المراجع في هذه الفترة.')}>
              {a.reviewers.length === 0 ? <p className="text-sm text-[#5b6660]">{tr('لا إجراءات في هذه الفترة.')}</p> : (
                <div className="space-y-2.5">
                  {a.reviewers.map((r) => {
                    const max = Math.max(1, ...a.reviewers!.map((x) => x.actions));
                    return (
                      <div key={r.name} className="grid grid-cols-[150px_1fr_auto] items-center gap-3 text-[13px]">
                        <b className="truncate">{r.name}</b>
                        <span className="flex h-3.5 overflow-hidden rounded bg-black/5" style={{ width: `${(r.actions / max) * 100}%` }}>
                          <span style={{ width: `${pctOf(r.verified, r.actions)}%`, background: GREEN }} />
                          <span style={{ width: `${pctOf(r.rejected, r.actions)}%`, background: '#EF4444' }} />
                          <span className="flex-1 bg-[#94A3B8]" />
                        </span>
                        <span className="text-[12px] tabular-nums text-[#5b6660]">{tr('{0} إجراء · {1} توثيق · {2} رفض', num(r.actions), num(r.verified), num(r.rejected))}</span>
                      </div>
                    );
                  })}
                  <Legend items={[[tr('توثيق'), GREEN], [tr('رفض'), '#EF4444'], [tr('إجراءات أخرى'), '#94A3B8']]} />
                </div>
              )}
            </Section>
          )}

          {a.satisfaction && a.satisfaction.answers > 0 && (
            <Section title={tr('رضا المُبلّغين عن الحل')} note={tr('ما قاله أصحاب البلاغات بعد إغلاقها: هل حُلّت فعلاً؟')}>
              <div className="grid grid-cols-[auto_1fr] items-center gap-6">
                <div className="text-center">
                  <p className="text-[34px] font-bold text-[#1c4f39]">{a.satisfaction.avgRating === null ? '—' : num(a.satisfaction.avgRating)}</p>
                  <Stars value={a.satisfaction.avgRating ?? 0} />
                  <p className="mt-1 text-[12px] text-[#5b6660]">{tr('من {0} تقييم', num(a.satisfaction.answers))}</p>
                </div>
                <StackBar parts={[
                  { key: 'ok', label: tr('أكّدوا الحل'), value: a.satisfaction.confirmedFixed, color: GREEN },
                  { key: 'no', label: tr('أعادوا فتح البلاغ'), value: a.satisfaction.reopened, color: '#EF4444' },
                ]} />
              </div>
            </Section>
          )}

          {a.ai && (
            <Section title={tr('دقة الذكاء الاصطناعي في الواقع')} note={tr('مقارنة أول تصنيف اقترحه Gemini بالتصنيف النهائي في البلاغات التي وثّقها المراجعون.')}>
              <div className="grid grid-cols-[180px_1fr] items-center gap-6">
                <Gauge value={a.ai.agreementRate} label={tr('اتفاق مع المراجع')} />
                <div className="grid grid-cols-3 gap-2.5">
                  <Kpi Icon={Bot} value={a.ai.avgConfidence === null ? '—' : `${num(Math.round(a.ai.avgConfidence * 100))}%`} label={tr('متوسط الثقة')} small />
                  <Kpi Icon={ShieldX} value={pct(a.ai.failureRate)} label={tr('فشل التحليل')} small />
                  <Kpi Icon={Timer} value={a.ai.medianLatencyMs === null ? '—' : tr('{0} ث', num(Math.round(a.ai.medianLatencyMs / 100) / 10))} label={tr('زمن التحليل')} small />
                </div>
              </div>
              {a.ai.topMistakes.length > 0 && (
                <div className="mt-4">
                  <p className="mb-1.5 text-[13px] font-semibold">{tr('أكثر التصحيحات')}</p>
                  <ul className="space-y-1 text-[13px]">
                    {a.ai.topMistakes.map((m) => (
                      <li key={`${m.from}-${m.to}`} className="flex items-center gap-2">
                        <span className="rounded bg-black/5 px-2 py-0.5">{m.fromName}</span><ArrowLeft className="flip-ltr size-3.5 text-[#5b6660]" /><b className="rounded bg-[#eef5f0] px-2 py-0.5">{m.toName}</b>
                        <span className="text-[#5b6660]">× {num(m.count)}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </Section>
          )}
          <Glossary staff />
        </Page>
      )}
      {!staff && <Page n={4} title={title} period={period}><Glossary staff={false} /></Page>}
    </div>
  );
}

// ───────── Findings in plain words ─────────

function useFindings(a: Analytics, staff: boolean) {
  const out: string[] = [];
  const total = a.totals.received;
  if (!total) return [tr('لا بلاغات في هذه الفترة.')];
  out.push(staff
    ? tr('وصل {0} بلاغاً في هذه الفترة، ورُوجع منها {1}.', num(total), pct(a.rates.reviewedShare))
    : tr('نُشر {0} بلاغاً موثّقاً في هذه الفترة.', num(total)));
  const [c1, c2] = a.byCategory;
  if (c1) out.push(c2
    ? tr('أكثر المشكلات تكراراً: «{0}» ({1}% من البلاغات)، تليها «{2}».', categoryName(c1), num(pctOf(c1.count, total)), categoryName(c2))
    : tr('أكثر المشكلات تكراراً: «{0}» ({1}% من البلاغات).', categoryName(c1), num(pctOf(c1.count, total))));
  const [ar] = a.byArea;
  if (ar) out.push(tr('أكثر المناطق بلاغات: {0} ({1} بلاغاً).', ar.name, num(ar.count)));
  if (a.timing.medianHoursToReview !== null) out.push(tr('نصف البلاغات رُوجعت خلال {0}، و90% منها خلال {1}.', hours(a.timing.medianHoursToReview), hours(a.timing.p90HoursToReview) ?? '—'));
  if (a.totals.closed) out.push(tr('حُلّ وأُغلق {0} بلاغاً ({1} من المنشور).', num(a.totals.closed), pct(a.rates.closedOfPublished)));
  if (staff && a.totals.open) out.push(tr('ما زال {0} بلاغاً بانتظار المراجعة: ابدأ بالأعلى أولوية.', num(a.totals.open)));
  const serious = a.bySeverity.CRITICAL + a.bySeverity.HIGH;
  if (serious) out.push(tr('{0} بلاغاً خطورتها عالية أو حرجة ({1}%).', num(serious), num(pctOf(serious, total))));
  if (a.satisfaction?.answers) out.push(tr('أكّد {0} من {1} مُبلّغين أن المشكلة حُلّت فعلاً.', num(a.satisfaction.confirmedFixed), num(a.satisfaction.answers)));
  if (staff && a.ai?.agreementRate !== null && a.ai?.agreementRate !== undefined) out.push(tr('اتفق الذكاء الاصطناعي مع قرار المراجع في {0} من الحالات.', pct(a.ai.agreementRate)));
  return out;
}

const STATUS_MEANING = (): Record<ReportStatus, string> => ({
  NEW: tr('وصل وحُلّل آلياً، بانتظار المراجعة'), UNDER_REVIEW: tr('يعمل عليه مراجع'), VERIFIED: tr('تأكد منه المراجع ونُشر'),
  IN_PROGRESS: tr('الجهة تعمل على حله'), CLOSED: tr('حُلّت المشكلة'), REJECTED: tr('غير صالح، مع السبب'), DUPLICATE: tr('رُبط ببلاغ أصلي'),
});

function Glossary({ staff }: { staff: boolean }) {
  const terms: [string, string][] = [
    [tr('الوسيط'), tr('القيمة التي نصف البلاغات أقل منها ونصفها أكثر. أدق من المتوسط لأن بلاغاً متأخراً جداً لا يشوّهه.')],
    [tr('90% خلال'), tr('المدة التي رُوجع خلالها 90% من البلاغات، فتكشف البلاغات المنسية.')],
    [tr('نسبة الحل من المنشور'), tr('كم من المشكلات الموثّقة أُغلق بعد معالجتها فعلاً.')],
    [tr('الخطورة'), tr('يقترحها الذكاء الاصطناعي من الصورة والوصف، ويستطيع المراجع تعديلها.')],
    ...(staff ? [[tr('اتفاق الذكاء الاصطناعي'), tr('كم مرة طابق أول تصنيف اقترحه Gemini التصنيف النهائي الذي اعتمده المراجع.')] as [string, string]] : []),
  ];
  return (
    <Section title={tr('كيف تقرأ هذا التقرير')}>
      <dl className="grid grid-cols-2 gap-x-6 gap-y-3 text-[12.5px]">
        {terms.map(([k, v]) => <div key={k}><dt className="font-bold text-[#1c4f39]">{k}</dt><dd className="leading-5 text-[#3d4741]">{v}</dd></div>)}
      </dl>
      <p className="mt-4 border-t border-black/10 pt-3 text-[11.5px] text-[#5b6660]">
        {staff
          ? tr('لا يحتوي هذا التقرير هويات المُبلّغين ولا بيانات تواصلهم. الأرقام من الخادم مباشرة، وهي نفسها في الشاشة وملف Excel.')
          : tr('يشمل التقرير البلاغات التي وثّقها المراجعون فقط، دون أي بيانات شخصية.')}
      </p>
    </Section>
  );
}

// ───────── Layout pieces ─────────

function Page({ n, title, period, children }: { n: number; title: string; period: string; children: ReactNode }) {
  return (
    <article className="report-page relative mx-auto flex min-h-[297mm] w-[210mm] flex-col bg-white p-[14mm] shadow-[0_2px_18px_rgba(0,0,0,0.12)] print:min-h-0 print:w-auto print:p-0 print:shadow-none">
      <div className="flex-1">{children}</div>
      <footer className="mt-6 flex items-center justify-between border-t border-black/10 pt-2 text-[10.5px] text-[#7a847e] print:hidden">
        <span>{title} · {period}</span><span>{num(n)}</span>
      </footer>
    </article>
  );
}

function Section({ title, note, children }: { title: string; note?: string; children: ReactNode }) {
  return (
    <section className="mb-6 break-inside-avoid">
      <h2 className="mb-1 flex items-center gap-2 text-[16px] font-bold text-[#1c4f39]"><span className="h-4 w-1 rounded bg-[#1c4f39]" />{title}</h2>
      {note && <p className="mb-3 text-[12px] text-[#5b6660]">{note}</p>}
      {!note && <div className="mb-3" />}
      {children}
    </section>
  );
}

function Kpi({ Icon, value, label, tone = '#1c4f39', small = false }: { Icon: LucideIcon; value: string; label: string; tone?: string; small?: boolean }) {
  return (
    <div className="rounded-xl border border-black/10 bg-[#f6f4ee] p-3">
      <Icon className="mb-1 size-4" style={{ color: tone }} aria-hidden />
      <p className={`${small ? 'text-[18px]' : 'text-[26px]'} font-bold leading-tight tabular-nums`} style={{ color: tone }}>{value}</p>
      <p className="text-[11.5px] text-[#5b6660]">{label}</p>
    </div>
  );
}

function Legend({ items }: { items: [string, string][] }) {
  return (
    <div className="flex flex-wrap gap-4 pt-1 text-[11.5px] text-[#5b6660]">
      {items.map(([l, c]) => <span key={l} className="inline-flex items-center gap-1.5"><i className="size-2.5 rounded-sm" style={{ background: c }} />{l}</span>)}
    </div>
  );
}

// ───────── Charts for paper ─────────

function Funnel({ steps }: { steps: { label: string; value: number; color: string }[] }) {
  const max = Math.max(1, steps[0]?.value ?? 1);
  return (
    <div className="space-y-1.5">
      {steps.map((s, i) => (
        <div key={s.label} className="grid grid-cols-[130px_1fr_70px] items-center gap-3 text-[13px]">
          <span className="font-semibold">{s.label}</span>
          <span className="flex justify-center">
            <span className="flex h-7 items-center justify-center rounded-md text-[12px] font-bold text-white" style={{ width: `${Math.max(6, (s.value / max) * 100)}%`, background: s.color }}>{num(s.value)}</span>
          </span>
          <span className="text-[12px] text-[#5b6660] tabular-nums">{i ? `${num(pctOf(s.value, max))}%` : '100%'}</span>
        </div>
      ))}
    </div>
  );
}

function Donut({ slices, total }: { slices: { key: string; value: number; color: string }[]; total: number }) {
  const r = 70;
  const c = 2 * Math.PI * r;
  let offset = 0;
  return (
    <svg viewBox="0 0 200 200" className="w-[200px]" role="img" aria-label={tr('توزيع البلاغات حسب الحالة')}>
      <circle cx="100" cy="100" r={r} fill="none" stroke="#eee" strokeWidth="30" />
      {total > 0 && slices.filter((s) => s.value > 0).map((s) => {
        const len = (s.value / total) * c;
        const el = <circle key={s.key} cx="100" cy="100" r={r} fill="none" stroke={s.color} strokeWidth="30"
          strokeDasharray={`${Math.max(0, len - 1.5)} ${c}`} strokeDashoffset={-offset} transform="rotate(-90 100 100)" />;
        offset += len;
        return el;
      })}
      <text x="100" y="96" textAnchor="middle" fontSize="30" fontWeight="700" fill="#1c4f39">{num(total)}</text>
      <text x="100" y="120" textAnchor="middle" fontSize="12" fill="#5b6660">{tr('بلاغاً')}</text>
    </svg>
  );
}

function TrendChart({ points, bucket, staff }: { points: Analytics['series']; bucket: Analytics['range']['bucket']; staff: boolean }) {
  const W = 680; const H = 230; const pad = { t: 14, r: 54, b: 30, l: 34 };
  const w = W - pad.l - pad.r; const h = H - pad.t - pad.b;
  const max = Math.max(4, ...points.flatMap((p) => [p.received, staff ? p.reviewed : 0]));
  const step = Math.ceil(max / 4);
  const top = step * 4;
  const x = (i: number) => pad.l + (points.length <= 1 ? w / 2 : (i / (points.length - 1)) * w);
  const y = (v: number) => pad.t + h - (v / top) * h;
  const line = (k: 'received' | 'reviewed') => points.map((p, i) => `${i ? 'L' : 'M'}${x(i)},${y(p[k])}`).join('');
  const every = Math.max(1, Math.ceil(points.length / 8));
  const last = points[points.length - 1];
  return (
    <div>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" style={{ direction: 'ltr' }} role="img" aria-label={tr('الوارد مقابل ما رُوجع')}>
        {[0, 1, 2, 3, 4].map((k) => (
          <g key={k}>
            <line x1={pad.l} x2={pad.l + w} y1={y(k * step)} y2={y(k * step)} stroke="#ebe7dd" />
            <text x={pad.l - 6} y={y(k * step)} dy="0.32em" textAnchor="end" fontSize="10" fill="#7a847e">{num(k * step)}</text>
          </g>
        ))}
        {points.map((p, i) => (points.length - 1 - i) % every === 0 && (
          <text key={p.start} x={x(i)} y={H - 10} textAnchor="middle" fontSize="10" fill="#7a847e">{axisLabel(p.start, bucket)}</text>
        ))}
        <path d={`${line('received')}L${x(points.length - 1)},${y(0)}L${x(0)},${y(0)}Z`} fill={GREEN} opacity="0.08" />
        <path d={line('received')} fill="none" stroke={GREEN} strokeWidth="2.2" strokeLinejoin="round" />
        {staff && <path d={line('reviewed')} fill="none" stroke={BLUE} strokeWidth="2.2" strokeLinejoin="round" strokeDasharray="0" />}
        {last && <>
          <text x={x(points.length - 1) + 7} y={y(last.received)} dy="0.32em" fontSize="11" fontWeight="700" fill={GREEN}>{num(last.received)}</text>
          {staff && <text x={x(points.length - 1) + 7} y={y(last.reviewed) + (Math.abs(y(last.reviewed) - y(last.received)) < 12 ? 12 : 0)} dy="0.32em" fontSize="11" fontWeight="700" fill={BLUE}>{num(last.reviewed)}</text>}
        </>}
      </svg>
      {staff && <Legend items={[[tr('وصلت'), GREEN], [tr('رُوجعت'), BLUE]]} />}
    </div>
  );
}

function Bars({ rows }: { rows: { key: string; label: string; value: number; color: string; note: string }[] }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  if (!rows.length) return <p className="text-sm text-[#5b6660]">{tr('لا بيانات في هذه الفترة.')}</p>;
  return (
    <div className="space-y-1.5">
      {rows.map((r) => (
        <div key={r.key} className="grid grid-cols-[150px_1fr_120px] items-center gap-3 text-[13px]">
          <span className="flex min-w-0 items-center gap-2"><i className="size-2.5 shrink-0 rounded-full" style={{ background: r.color }} /><span className="truncate font-semibold">{r.label}</span></span>
          <span className="flex items-center gap-2">
            <span className="h-4 rounded-e" style={{ width: `${Math.max(2, (r.value / max) * 100)}%`, background: r.color }} />
            <b className="tabular-nums">{num(r.value)}</b>
          </span>
          <span className="text-[11.5px] text-[#5b6660]">{r.note}</span>
        </div>
      ))}
    </div>
  );
}

function StackBar({ parts }: { parts: { key: string; label: string; value: number; color: string }[] }) {
  const total = parts.reduce((s, p) => s + p.value, 0);
  if (!total) return <p className="text-sm text-[#5b6660]">{tr('لا بيانات في هذه الفترة.')}</p>;
  return (
    <div>
      <div className="flex h-8 overflow-hidden rounded-lg">
        {parts.filter((p) => p.value).map((p) => (
          <span key={p.key} className="flex items-center justify-center border-e-2 border-white text-[12px] font-bold text-white last:border-e-0"
            style={{ width: `${(p.value / total) * 100}%`, background: p.color }}>{pctOf(p.value, total) >= 7 ? `${num(pctOf(p.value, total))}%` : ''}</span>
        ))}
      </div>
      <div className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-[12px]">
        {parts.map((p) => <span key={p.key} className="inline-flex items-center gap-1.5"><i className="size-2.5 rounded-sm" style={{ background: p.color }} />{p.label}{' '}<b className="tabular-nums">{num(p.value)}</b></span>)}
      </div>
    </div>
  );
}

function Gauge({ value, label }: { value: number | null; label: string }) {
  const v = value ?? 0;
  const r = 60; const c = Math.PI * r;
  return (
    <svg viewBox="0 0 160 100" className="w-[170px]" role="img" aria-label={label}>
      <path d="M20 85 A60 60 0 0 1 140 85" fill="none" stroke="#eee" strokeWidth="16" strokeLinecap="round" />
      {value !== null && <path d="M20 85 A60 60 0 0 1 140 85" fill="none" stroke={v >= 75 ? GREEN : v >= 50 ? '#D97706' : '#B91C1C'} strokeWidth="16" strokeLinecap="round" strokeDasharray={`${(v / 100) * c} ${c}`} />}
      <text x="80" y="76" textAnchor="middle" fontSize="24" fontWeight="700" fill="#1c4f39">{pct(value)}</text>
      <text x="80" y="97" textAnchor="middle" fontSize="10.5" fill="#5b6660">{label}</text>
    </svg>
  );
}

function Stars({ value }: { value: number }) {
  return (
    <span className="inline-flex gap-0.5" aria-label={tr('{0} من 5', num(value))}>
      {[1, 2, 3, 4, 5].map((i) => <Star key={i} className="size-4" style={{ color: '#F59E0B', fill: i <= Math.round(value) ? '#F59E0B' : 'transparent' }} />)}
    </span>
  );
}

