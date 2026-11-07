import { SEVERITIES, type ReportStatus, type Severity } from '@balligh/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle, ArrowRight, Ban, CheckCircle2, Clock, Copy, Eye, EyeOff, Gauge, Lock, Mail, MapPin, MessageSquareText,
  Phone, PlayCircle, RotateCcw, ScanSearch, Trash2, User, Users, X, type LucideIcon,
} from 'lucide-react';
import { useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { Circle, Marker, Tooltip } from 'react-leaflet';
import { Link, useParams } from 'react-router';
import { BaseMap, pinIcon } from '../../components/map';
import { CategoryChip, PriorityBadge, SeverityBadge, StatusBadge, Timeline } from '../../components/report';
import { Alert, Button, Card, cx, Spinner } from '../../components/ui';
import { del, get, patch, post } from '../../lib/api';
import { timeAgo, type Category } from '../../lib/reports';
import type { ReviewDetails } from '../../lib/review';
import { dateFormat, dateTimeFormat, errorText, numberFormat, t } from '../../i18n';
import { ChatPanel } from '../../components/chat';
import { Gallery } from '../app/ReportDetailsPage';

const ACTION_ICON: Record<ReportStatus, LucideIcon> = {
  UNDER_REVIEW: PlayCircle, VERIFIED: CheckCircle2, REJECTED: Ban, CLOSED: Lock, NEW: RotateCcw, DUPLICATE: RotateCcw,
};
const ACTION_VARIANT: Partial<Record<ReportStatus, 'primary' | 'secondary' | 'danger'>> = { VERIFIED: 'primary', REJECTED: 'danger' };
const REASON_REQUIRED: ReportStatus[] = ['REJECTED', 'CLOSED'];

/**
 * SPEC page 26: everything a reviewer needs to decide on one report — photos, exact location with nearby
 * reports, the AI suggestion, the author's contact, internal notes — and the actions allowed from its status.
 */
export function ReviewReportPage() {
  const { id } = useParams();
  const qc = useQueryClient();
  const [action, setAction] = useState<ReportStatus | null>(null);
  const q = useQuery({ queryKey: ['review', 'report', id], queryFn: () => get<ReviewDetails>(`/review/reports/${id}`) });
  const refresh = () => qc.invalidateQueries({ queryKey: ['review'] });

  if (q.isLoading) return <Spinner />;
  if (q.isError) return <Alert tone="error">{errorText(q.error)}</Alert>;
  const d = q.data!;
  const { report } = d;

  return (
    <>
      <Link to="/app/review" className="mb-4 inline-flex items-center gap-1 text-sm font-medium text-ink-2 hover:text-ink">
        <ArrowRight className="size-4" /> قائمة المراجعة
      </Link>

      <div className="mb-5 flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge status={report.status} />
            {report.severity && <SeverityBadge severity={report.severity} />}
            <PriorityBadge level={report.priorityLevel} score={report.priorityScore} />
            <span className={cx('inline-flex items-center gap-1 text-xs font-medium', report.isPubliclyVisible ? 'text-emerald-700 dark:text-emerald-300' : 'text-muted')}>
              {report.isPubliclyVisible ? <><Eye className="size-3.5" /> منشور على الخريطة</> : <><EyeOff className="size-3.5" /> غير منشور</>}
            </span>
          </div>
          <h1 className="mt-3 text-2xl font-bold sm:text-3xl">{report.category?.nameAr ?? 'بلاغ بانتظار التصنيف'}</h1>
          <p className="mt-1 text-sm text-muted"><span dir="ltr">{report.reference}</span> · {dateTimeFormat.format(new Date(report.createdAt))} ({timeAgo(report.createdAt)})</p>
        </div>
      </div>

      {/* Actions allowed from the current status */}
      <Card className="mb-6 flex flex-wrap items-center gap-3 p-4">
        <span className="text-sm font-medium text-ink-2">الإجراء:</span>
        {d.allowedTransitions.map((s) => {
          const Icon = ACTION_ICON[s];
          return (
            <Button key={s} size="sm" variant={ACTION_VARIANT[s] ?? 'secondary'} onClick={() => setAction(s)}>
              <Icon className="size-4" /> {t(`review.action.${s}`)}
            </Button>
          );
        })}
        {report.closeReason && <span className="text-sm text-muted">السبب المسجّل: {report.closeReason}</span>}
      </Card>
      <DuplicateBanner d={d} />
      {action && <StatusDialog reportId={report.id} status={action} onClose={() => setAction(null)} onDone={() => { setAction(null); refresh(); }} />}

      <div className="grid gap-6 lg:grid-cols-[1.4fr_1fr]">
        <div className="space-y-6">
          <Gallery report={report} />
          <Card>
            <h2 className="mb-2 flex flex-wrap items-center gap-2 text-lg font-semibold">وصف المُبلّغ
              {report.descriptionOrigin && report.descriptionOrigin !== 'USER' && (
                <span className="rounded-full bg-surface-2 px-2.5 py-0.5 text-xs font-medium text-ink-2" title="بدأ المُبلّغ من مسودة كتبها الذكاء الاصطناعي من الصورة">
                  {report.descriptionOrigin === 'AI_DRAFT' ? 'مسودة آلية قبلها كما هي' : 'مسودة آلية عدّلها المُبلّغ'}
                </span>
              )}
            </h2>
            <p className="whitespace-pre-line leading-7 text-ink-2">{report.description}</p>
            <p className="mt-3 text-sm text-muted">لوحظت: {dateTimeFormat.format(new Date(report.observedAt))}</p>
          </Card>
          <LocationCard d={d} />
          <ChatPanel reportId={report.id} />
          <NotesCard d={d} onChanged={refresh} />
        </div>

        <div className="space-y-6">
          <ClassificationCard d={d} onChanged={refresh} />
          <PriorityCard d={d} onChanged={refresh} />
          <AiCard d={d} />
          <AuthorCard d={d} />
          <Card>
            <h2 className="mb-4 text-lg font-semibold">سجل الحالة</h2>
            <Timeline history={d.history} />
          </Card>
        </div>
      </div>
    </>
  );
}

// ───────── Duplicate links ─────────

function DuplicateBanner({ d }: { d: ReviewDetails }) {
  if (!d.duplicateOf && !d.duplicates.length && !d.candidates.length) return null;
  const ref = (id: number, reference: string) => <Link key={id} to={`/app/review/${id}`} className="font-semibold underline" dir="ltr">{reference}</Link>;
  return (
    <div className="mb-6 space-y-2">
      {d.duplicateOf && (
        <Alert tone="info">
          <span className="inline-flex flex-wrap items-center gap-1.5"><Copy className="size-4" /> هذا البلاغ مُدمج كمكرر للبلاغ {ref(d.duplicateOf.id, d.duplicateOf.reference)}. لفك الدمج اختر «بدء المراجعة».</span>
        </Alert>
      )}
      {d.duplicates.length > 0 && (
        <Alert tone="success">
          <span className="inline-flex flex-wrap items-center gap-1.5">
            <Copy className="size-4" /> دُمج فيه {numberFormat.format(d.duplicates.length)} بلاغ مكرر (تُحسب تأكيدات):
            {d.duplicates.map((x, i) => <span key={x.id}>{i > 0 && '، '}{ref(x.id, x.reference)}</span>)}
          </span>
        </Alert>
      )}
      {d.candidates.length > 0 && (
        <Alert tone="info">
          <span className="inline-flex flex-wrap items-center gap-1.5">
            <Copy className="size-4" /> يُحتمل أن يكون مكرراً مع:
            {d.candidates.map((c, i) => <span key={c.id}>{i > 0 && '، '}{ref(c.otherId, c.otherReference)} ({numberFormat.format(Math.round(c.totalScore * 100))}%)</span>)}
            <Link to="/app/review/duplicates" className="ms-2 font-medium text-brand-700 dark:text-brand-300">احسم من صفحة التكرار</Link>
          </span>
        </Alert>
      )}
    </div>
  );
}

// ───────── Status change dialog ─────────

function StatusDialog({ reportId, status, onClose, onDone }: { reportId: number; status: ReportStatus; onClose: () => void; onDone: () => void }) {
  const [reason, setReason] = useState('');
  const required = REASON_REQUIRED.includes(status);
  const m = useMutation({ mutationFn: () => post(`/review/reports/${reportId}/status`, { status, reason: reason.trim() || undefined }), onSuccess: onDone });
  const submit = (e: FormEvent) => { e.preventDefault(); m.mutate(); };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-4 sm:items-center" role="dialog" aria-modal aria-labelledby="status-title" onClick={onClose}>
      <form onSubmit={submit} onClick={(e) => e.stopPropagation()} className="w-full max-w-md rounded-card border border-line bg-surface p-6 shadow-xl">
        <div className="mb-3 flex items-start justify-between gap-4">
          <h2 id="status-title" className="text-lg font-semibold">{t(`review.action.${status}`)}</h2>
          <button type="button" onClick={onClose} className="text-muted hover:text-ink" aria-label="إغلاق"><X className="size-5" /></button>
        </div>
        <p className="mb-4 text-sm text-ink-2">{t(`review.actionHint.${status}`)}</p>
        <label className="block">
          <span className="mb-1.5 block text-sm font-medium text-ink-2">
            السبب {required ? <span className="text-red-600">*</span> : <span className="text-muted">({t('common.optional')})</span>}
          </span>
          <textarea value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} rows={3} autoFocus required={required}
            placeholder={status === 'REJECTED' ? 'مثال: الصورة لا تُظهر المشكلة الموصوفة.' : status === 'CLOSED' ? 'مثال: أُزيلت النفايات بتاريخ اليوم.' : ''}
            className="w-full rounded-xl border border-line bg-surface p-3 text-sm focus:border-brand-500 focus:outline-none" />
          <span className="text-xs text-muted">يظهر السبب لصاحب البلاغ في سجل الحالة.</span>
        </label>
        {m.isError && <div className="mt-3"><Alert tone="error">{errorText(m.error)}</Alert></div>}
        <div className="mt-5 flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>{t('common.cancel')}</Button>
          <Button type="submit" variant={ACTION_VARIANT[status] ?? 'primary'} loading={m.isPending} disabled={required && !reason.trim()}>تأكيد</Button>
        </div>
      </form>
    </div>
  );
}

// ───────── Location + nearby reports ─────────

function LocationCard({ d }: { d: ReviewDetails }) {
  const { report, nearby } = d;
  const pos: [number, number] = [report.latitude, report.longitude];
  const main = useMemo(() => pinIcon(report.category?.color ?? '#225f44', 34), [report.category?.color]);
  const other = useMemo(() => pinIcon('#94a3b8', 22), []);
  return (
    <Card>
      <h2 className="mb-3 flex items-center gap-2 text-lg font-semibold"><MapPin className="size-5 text-brand-600" /> الموقع الدقيق</h2>
      <BaseMap satellite center={pos} zoom={18} className="h-72">
        {report.accuracyMeters ? <Circle center={pos} radius={report.accuracyMeters} pathOptions={{ color: '#225f44', weight: 1, fillOpacity: 0.12 }} /> : null}
        {nearby.map((n) => (
          <Marker key={n.id} position={[n.latitude, n.longitude]} icon={other}>
            <Tooltip>{n.reference} · {numberFormat.format(n.distanceMeters)} م</Tooltip>
          </Marker>
        ))}
        <Marker position={pos} icon={main} zIndexOffset={1000}><Tooltip>{report.reference} (هذا البلاغ)</Tooltip></Marker>
      </BaseMap>
      <p className="mt-2 text-sm text-muted" dir="ltr">
        {report.latitude.toFixed(6)}, {report.longitude.toFixed(6)}
        {report.accuracyMeters ? ` ±${report.accuracyMeters}m` : ''}
      </p>
      <p className="text-sm text-muted">{report.area ? `${report.area.name} (${t(`areaTypes.${report.area.type}`)})` : 'خارج المناطق المعرّفة'}</p>

      <h3 className="mt-5 mb-2 font-semibold">بلاغات مفتوحة قريبة ({numberFormat.format(nearby.length)})</h3>
      {nearby.length === 0 ? (
        <p className="text-sm text-muted">لا توجد بلاغات مفتوحة قريبة. غالباً ليس مكرراً.</p>
      ) : (
        <ul className="space-y-2">
          {nearby.map((n) => (
            <li key={n.id}>
              <Link to={`/app/review/${n.id}`} className="flex items-center gap-3 rounded-xl border border-line p-2 hover:border-brand-300">
                {n.thumbUrl ? <img src={n.thumbUrl} alt="" className="size-12 rounded-lg object-cover" /> : <span className="size-12 rounded-lg bg-surface-2" />}
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-2"><CategoryChip category={n.category} /><StatusBadge status={n.status} /></span>
                  <span className="block truncate text-sm text-ink-2">{n.summary}</span>
                </span>
                <span className="shrink-0 text-xs text-muted">{numberFormat.format(n.distanceMeters)} م</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

// ───────── Category + severity ─────────

function ClassificationCard({ d, onChanged }: { d: ReviewDetails; onChanged: () => void }) {
  const { report } = d;
  const [category, setCategory] = useState(report.category?.code ?? '');
  const [severity, setSeverity] = useState<Severity | ''>(report.severity ?? '');
  const categories = useQuery({ queryKey: ['public', 'categories'], queryFn: () => get<{ categories: Category[] }>('/public/categories') });
  const dirty = category !== (report.category?.code ?? '') || severity !== (report.severity ?? '');
  const m = useMutation({
    mutationFn: () => patch(`/review/reports/${report.id}`, { ...(category ? { categoryCode: category } : {}), ...(severity ? { severity } : {}) }),
    onSuccess: onChanged,
  });

  return (
    <Card>
      <h2 className="mb-4 text-lg font-semibold">التصنيف والخطورة</h2>
      <div className="space-y-3">
        <label className="block">
          <span className="mb-1 block text-sm text-muted">الفئة</span>
          <select value={category} onChange={(e) => setCategory(e.target.value)} className="h-10 w-full rounded-xl border border-line bg-surface px-3 text-sm">
            {!category && <option value="">— اختر —</option>}
            {categories.data?.categories.map((c) => <option key={c.code} value={c.code}>{c.nameAr}</option>)}
          </select>
        </label>
        <div>
          <span className="mb-1 block text-sm text-muted">الخطورة</span>
          <div className="grid grid-cols-4 gap-1.5" role="radiogroup" aria-label="الخطورة">
            {SEVERITIES.map((s) => (
              <button key={s} type="button" role="radio" aria-checked={severity === s} onClick={() => setSeverity(s)}
                className={cx('h-9 rounded-lg border text-sm font-medium', severity === s ? 'border-brand-500 bg-brand-50 text-brand-800 dark:bg-brand-900/40 dark:text-brand-200' : 'border-line text-ink-2 hover:border-brand-300')}>
                {t(`severity.${s}`)}
              </button>
            ))}
          </div>
        </div>
        {m.isError && <Alert tone="error">{errorText(m.error)}</Alert>}
        {m.isSuccess && !dirty && <p className="text-sm text-emerald-700 dark:text-emerald-300">حُفظ التعديل وأُعيد حساب الأولوية.</p>}
        <Button size="sm" disabled={!dirty} loading={m.isPending} onClick={() => m.mutate()}>{t('common.save')}</Button>
      </div>
    </Card>
  );
}

// ───────── Priority (automatic or manual with a reason) ─────────

function PriorityCard({ d, onChanged }: { d: ReviewDetails; onChanged: () => void }) {
  const { report } = d;
  const [editing, setEditing] = useState(false);
  const [score, setScore] = useState(report.priorityScore);
  const [reason, setReason] = useState('');
  const set = useMutation({ mutationFn: () => patch(`/review/reports/${report.id}`, { priority: { score, reason } }), onSuccess: () => { setEditing(false); setReason(''); onChanged(); } });
  const reset = useMutation({ mutationFn: () => patch(`/review/reports/${report.id}`, { priority: null }), onSuccess: onChanged });

  return (
    <Card>
      <h2 className="mb-3 flex items-center gap-2 text-lg font-semibold"><Gauge className="size-5 text-brand-600" /> الأولوية</h2>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <span className="text-4xl font-bold tabular-nums">{numberFormat.format(report.priorityScore)}</span>
          <span className="text-muted"> / ١٠٠</span>
          <p className="mt-1 text-sm text-ink-2">{t(`priority.${report.priorityLevel}`)} · {report.priorityOverride ? 'محدّدة يدوياً' : 'محسوبة تلقائياً'}</p>
        </div>
        {!editing && (
          report.priorityOverride
            ? <Button size="sm" variant="secondary" loading={reset.isPending} onClick={() => reset.mutate()}><RotateCcw className="size-4" /> العودة للحساب التلقائي</Button>
            : <Button size="sm" variant="secondary" className="whitespace-nowrap" onClick={() => setEditing(true)}>تعديل يدوي</Button>
        )}
      </div>
      <div className="mt-3 h-2 overflow-hidden rounded-full bg-surface-2">
        <span className="block h-full rounded-full bg-brand-500" style={{ width: `${report.priorityScore}%` }} />
      </div>
      {!report.priorityOverride && !editing && (
        <p className="mt-3 text-xs leading-5 text-muted">تُحسب من الخطورة، ووزن الفئة، وعدد التأكيدات، وحداثة البلاغ، ونوع الموقع (المخيمات ومواقع النزوح أعلى).</p>
      )}
      {editing && (
        <form className="mt-4 space-y-3 rounded-xl border border-line p-3" onSubmit={(e) => { e.preventDefault(); set.mutate(); }}>
          <label className="block">
            <span className="flex justify-between text-sm text-muted"><span>الدرجة الجديدة</span><b className="text-ink">{numberFormat.format(score)}</b></span>
            <input type="range" min={0} max={100} value={score} onChange={(e) => setScore(Number(e.target.value))} className="w-full accent-brand-600" />
          </label>
          <label className="block">
            <span className="mb-1 block text-sm text-muted">السبب (يُحفظ في سجل العمليات)</span>
            <input value={reason} onChange={(e) => setReason(e.target.value)} minLength={3} maxLength={300} required placeholder="مثال: قرب مدرسة"
              className="h-10 w-full rounded-xl border border-line bg-surface px-3 text-sm" />
          </label>
          {set.isError && <Alert tone="error">{errorText(set.error)}</Alert>}
          <div className="flex gap-2">
            <Button size="sm" type="submit" loading={set.isPending} disabled={reason.trim().length < 3}>{t('common.save')}</Button>
            <Button size="sm" type="button" variant="ghost" onClick={() => setEditing(false)}>{t('common.cancel')}</Button>
          </div>
        </form>
      )}
    </Card>
  );
}

// ───────── AI suggestion ─────────

function AiCard({ d }: { d: ReviewDetails }) {
  const a = d.analyses[0];
  const categories = useQuery({ queryKey: ['public', 'categories'], queryFn: () => get<{ categories: Category[] }>('/public/categories') });
  const suggested = categories.data?.categories.find((c) => c.code === a?.categoryCode);
  return (
    <Card className="border-brand-200 dark:border-brand-800">
      <h2 className="mb-3 flex items-center gap-2 text-lg font-semibold"><ScanSearch className="size-5 text-brand-600" /> التصنيف المقترح (Gemini)</h2>
      {!a && <p className="text-sm text-muted">{d.report.aiStatus === 'PENDING' ? 'التحليل جارٍ…' : 'لا يوجد تحليل.'}</p>}
      {a?.status === 'FAILED' && <Alert tone="error">فشل التحليل الآلي: {a.error ?? 'خطأ غير معروف'}. صنّف البلاغ يدوياً.</Alert>}
      {a?.status === 'DONE' && (
        <dl className="space-y-3 text-sm">
          <Row label="الفئة المقترحة">{a.categoryCode === 'NOT_A_PROBLEM' ? <span className="text-amber-700">لا تظهر مشكلة واضحة</span> : suggested ? <CategoryChip category={suggested} /> : a.categoryCode}</Row>
          {a.confidence !== null && <Row label="الثقة">{numberFormat.format(Math.round(a.confidence * 100))}%</Row>}
          {a.severity && <Row label="الخطورة المقترحة">{t(`severity.${a.severity}`)}</Row>}
          {a.summary && <div><dt className="text-muted">الملخص</dt><dd className="mt-1 leading-6">{a.summary}</dd></div>}
          {a.hazards && a.hazards.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {a.hazards.map((h) => <span key={h} className="inline-flex items-center gap-1 rounded-full bg-red-50 px-2 py-0.5 text-xs text-red-700 dark:bg-red-950/40 dark:text-red-300"><AlertTriangle className="size-3" /> {h}</span>)}
            </div>
          )}
          {a.imageTextConsistent === false && <p className="rounded-lg bg-amber-50 p-2 text-amber-800 dark:bg-amber-950/40 dark:text-amber-200">الصورة لا تطابق الوصف بحسب النموذج. تحقق قبل التوثيق.</p>}
          {a.containsPeople && <p className="rounded-lg bg-surface-2 p-2 text-ink-2">في الصورة أشخاص: لن تظهر الصور للعامة حتى بعد النشر.</p>}
          <p className="border-t border-line pt-2 text-xs text-muted">
            {a.model.replace('mock:', 'وضع تجريبي · ')}{a.latencyMs ? ` · ${numberFormat.format(Math.round(a.latencyMs / 100) / 10)} ث` : ''}
            {d.analyses.length > 1 && ` · ${numberFormat.format(d.analyses.length)} تحليلات`}
          </p>
        </dl>
      )}
    </Card>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return <div className="flex justify-between gap-3"><dt className="text-muted">{label}</dt><dd className="font-medium">{children}</dd></div>;
}

// ───────── Author ─────────

function AuthorCard({ d }: { d: ReviewDetails }) {
  const a = d.author;
  return (
    <Card>
      <h2 className="mb-3 flex items-center gap-2 text-lg font-semibold"><User className="size-5 text-brand-600" /> المُبلّغ</h2>
      {!a ? <p className="text-sm text-muted">حساب محذوف.</p> : (
        <div className="space-y-2 text-sm">
          <p className="font-semibold">{a.name}</p>
          <p className="flex items-center gap-2 text-ink-2"><Mail className="size-4" /> <a href={`mailto:${a.email}`} dir="ltr" className="hover:underline">{a.email}</a></p>
          {a.phone && <p className="flex items-center gap-2 text-ink-2"><Phone className="size-4" /> <a href={`tel:${a.phone}`} dir="ltr" className="hover:underline">{a.phone}</a></p>}
          <p className="flex items-center gap-2 text-muted"><Users className="size-4" /> {numberFormat.format(a.reportsCount)} بلاغ · عضو منذ {dateFormat.format(new Date(a.createdAt))}</p>
          <p className="text-xs text-muted">لا تظهر هذه البيانات لأي جهة عامة.</p>
        </div>
      )}
    </Card>
  );
}

// ───────── Internal notes ─────────

function NotesCard({ d, onChanged }: { d: ReviewDetails; onChanged: () => void }) {
  const [body, setBody] = useState('');
  const add = useMutation({ mutationFn: () => post(`/review/reports/${d.report.id}/notes`, { body }), onSuccess: () => { setBody(''); onChanged(); } });
  const remove = useMutation({ mutationFn: (noteId: number) => del(`/review/notes/${noteId}`), onSuccess: onChanged });

  return (
    <Card>
      <h2 className="mb-1 flex items-center gap-2 text-lg font-semibold"><MessageSquareText className="size-5 text-brand-600" /> ملاحظات داخلية</h2>
      <p className="mb-4 text-sm text-muted">للمراجعين فقط، لا يراها صاحب البلاغ.</p>
      {d.notes.length > 0 && (
        <ul className="mb-4 space-y-3">
          {d.notes.map((n) => (
            <li key={n.id} className="rounded-xl bg-surface-2 p-3">
              <div className="mb-1 flex items-center gap-2 text-xs text-muted">
                <b className="text-ink-2">{n.by ?? 'مراجع'}</b>
                <span className="inline-flex items-center gap-1"><Clock className="size-3" /> {timeAgo(n.createdAt)}</span>
                {n.mine && (
                  <button onClick={() => remove.mutate(n.id)} disabled={remove.isPending} className="ms-auto text-muted hover:text-red-600" aria-label="حذف الملاحظة">
                    <Trash2 className="size-4" />
                  </button>
                )}
              </div>
              <p className="whitespace-pre-line text-sm">{n.body}</p>
            </li>
          ))}
        </ul>
      )}
      <form onSubmit={(e) => { e.preventDefault(); add.mutate(); }} className="space-y-2">
        <textarea value={body} onChange={(e) => setBody(e.target.value)} rows={2} maxLength={2000} placeholder="اكتب ملاحظة للفريق…"
          className="w-full rounded-xl border border-line bg-surface p-3 text-sm focus:border-brand-500 focus:outline-none" />
        {add.isError && <Alert tone="error">{errorText(add.error)}</Alert>}
        <Button size="sm" type="submit" loading={add.isPending} disabled={body.trim().length < 2}>إضافة ملاحظة</Button>
      </form>
    </Card>
  );
}
