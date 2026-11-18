/**
 * Early warning for public health: every area the team covers, coloured by its risk this week, the open
 * alerts with what to do, and how the score is calculated (so anyone can check it).
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Activity, ArrowUpRight, BellRing, Bug, CheckCircle2, Droplets, HeartPulse, Info, RefreshCw, ShieldCheck } from 'lucide-react';
import L from 'leaflet';
import { useEffect, useRef, useState } from 'react';
import { GeoJSON, Popup, useMap } from 'react-leaflet';
import { useSession } from '../../auth/session';
import { CategoryIcon } from '../../components/categoryIcon';
import { Sparkline } from '../../components/charts';
import { EmptyArt } from '../../components/illustrations';
import { BaseMap } from '../../components/map';
import { Alert, Button, Card, cx, Modal, PageHeader, Spinner, StatTile, TextArea } from '../../components/ui';
import { useFormErrors } from '../../hooks/useFormErrors';
import { get, post } from '../../lib/api';
import { timeAgo } from '../../lib/reports';
import { categoryName, errorText, numberFormat, t, tr } from '../../i18n';

type Level = 'WATCH' | 'WARNING' | 'ALERT';
type Hazard = 'WATERBORNE' | 'VECTOR';
type AreaRisk = {
  area: { id: number; name: string; type: string; organization: string | null; polygon: GeoJSON.GeoJsonObject | null };
  score: number; level: Level | null; hazards: Hazard[]; signals: Record<string, number>; baseline: number; rising: boolean; combined: boolean; daily: number[];
};
type HealthAlert = {
  id: number; areaId: number; level: Level; peakLevel: Level; score: number; hazards: Hazard[]; openedAt: string; updatedAt: string;
  acknowledgedAt: string | null; note: string | null; resolvedAt: string | null;
  area: { name: string; type: string }; acknowledgedBy: { name: string } | null;
};
type Health = { areas: AreaRisk[]; alerts: HealthAlert[]; method: { windowDays: number; weights: Record<string, number> } };
type CategoryLite = { code: string; nameAr: string; nameEn: string; color: string; icon: string };

/** Status colours (reserved for state): calm, watch, warning, alert. Each also carries a label and an icon. */
const LEVEL_STYLE: Record<Level | 'NONE', { hex: string; chip: string; label: () => string }> = {
  NONE: { hex: '#94a3b8', chip: 'bg-surface-2 text-ink-2', label: () => tr('هادئ') },
  WATCH: { hex: '#ca8a04', chip: 'bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-200', label: () => tr('مراقبة') },
  WARNING: { hex: '#ea580c', chip: 'bg-orange-50 text-orange-800 dark:bg-orange-950/40 dark:text-orange-200', label: () => tr('تحذير') },
  ALERT: { hex: '#dc2626', chip: 'bg-red-50 text-red-800 dark:bg-red-950/40 dark:text-red-200', label: () => tr('إنذار') },
};
const HAZARD = (): Record<Hazard, { Icon: typeof Droplets; label: string; action: string }> => ({
  WATERBORNE: { Icon: Droplets, label: tr('أمراض منقولة بالمياه'), action: tr('أصلحوا تسرّب الصرف واعزلوه عن مصادر المياه، عقّموا مياه الشرب بالكلور وافحصوها، ووزّعوا أدوات النظافة وأملاح الإماهة.') },
  VECTOR: { Icon: Bug, label: tr('أمراض تنقلها الحشرات والقوارض'), action: tr('جفّفوا المياه الراكدة، اجمعوا النفايات بانتظام، ورشّوا المبيدات وضعوا مصائد القوارض حول الخيام.') },
});

export function HealthWarningPage() {
  const { isAdmin, user } = useSession();
  const canAct = (user?.memberships.length ?? 0) > 0;
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['review', 'health'], queryFn: () => get<Health>('/review/health'), refetchInterval: 5 * 60_000 });
  const cats = useQuery({ queryKey: ['public', 'categories'], queryFn: () => get<{ categories: CategoryLite[] }>('/public/categories') });
  const check = useMutation({ mutationFn: () => post('/review/health/check', {}), onSuccess: () => qc.invalidateQueries({ queryKey: ['review', 'health'] }), meta: { success: tr('اكتمل الفحص.') } });
  const [ack, setAck] = useState<HealthAlert | null>(null);
  const catOf = (code: string) => cats.data?.categories.find((c) => c.code === code);

  if (q.isLoading) return <Spinner />;
  if (q.isError) return <Alert tone="error">{errorText(q.error)}</Alert>;
  const { areas, alerts } = q.data!;
  const open = alerts.filter((a) => !a.resolvedAt);
  const count = (l: Level) => areas.filter((a) => a.level === l).length;

  return (
    <>
      <PageHeader title={tr('الإنذار المبكر الصحي')}
        subtitle={tr('مؤشرات بيئية تسبق انتشار الأمراض: الصرف الصحي، المياه، النفايات والحشرات في كل منطقة خلال آخر 7 أيام.')}
        actions={isAdmin ? <Button variant="secondary" loading={check.isPending} onClick={() => check.mutate()}><RefreshCw className="size-4" />{' '}{tr('افحص الآن')}</Button> : undefined} />

      <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        <StatTile Icon={BellRing} label={tr('إنذارات مفتوحة')} value={open.length} tone="red" />
        <StatTile Icon={HeartPulse} label={tr('مناطق في «إنذار»')} value={count('ALERT')} tone="red" />
        <StatTile Icon={Activity} label={tr('مناطق في «تحذير»')} value={count('WARNING')} tone="amber" />
        <StatTile Icon={ShieldCheck} label={tr('مناطق هادئة')} value={areas.filter((a) => !a.level).length} tone="brand" />
      </div>

      {open.length > 0 && (
        <section className="mt-6 space-y-3" aria-label={tr('إنذارات مفتوحة')}>
          {open.map((a) => <AlertCard key={a.id} alert={a} onAck={canAct ? () => setAck(a) : undefined} />)}
        </section>
      )}

      <div className="mt-6 grid gap-6 xl:grid-cols-[1.15fr_1fr]">
        <Card className="overflow-hidden p-0">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-5 py-3">
            <h2 className="font-semibold">{tr('خريطة الخطر')}</h2>
            <ul className="flex flex-wrap gap-3 text-xs text-ink-2">
              {(['NONE', 'WATCH', 'WARNING', 'ALERT'] as const).map((l) => (
                <li key={l} className="inline-flex items-center gap-1.5"><span className="size-2.5 rounded-sm" style={{ background: LEVEL_STYLE[l].hex }} />{LEVEL_STYLE[l].label()}</li>
              ))}
            </ul>
          </div>
          <BaseMap className="h-[420px]">
            {areas.map((a) => a.area.polygon && (
              <GeoJSON key={`${a.area.id}-${a.level}`} data={a.area.polygon}
                style={{ color: LEVEL_STYLE[a.level ?? 'NONE'].hex, weight: 2, fillColor: LEVEL_STYLE[a.level ?? 'NONE'].hex, fillOpacity: a.level ? 0.28 : 0.06 }}>
                <Popup>
                  <b>{a.area.name}</b> · {LEVEL_STYLE[a.level ?? 'NONE'].label()}<br />{tr('مؤشر الخطر')}: {numberFormat.format(a.score)}
                </Popup>
              </GeoJSON>
            ))}
            <FitAreas polygons={areas.map((a) => a.area.polygon).filter((x): x is GeoJSON.GeoJsonObject => !!x)} />
          </BaseMap>
        </Card>

        <Card className="p-0">
          <h2 className="border-b border-line px-5 py-3 font-semibold">{tr('المناطق حسب الخطر')}</h2>
          {areas.length === 0 ? (
            <div className="py-10 text-center"><EmptyArt Icon={ShieldCheck} /><p className="mt-3 text-sm text-muted">{tr('لا مناطق مرسومة لفريقك بعد.')}</p></div>
          ) : (
            <ul className="max-h-[420px] divide-y divide-line overflow-y-auto">
              {areas.map((a) => <AreaRow key={a.area.id} risk={a} catOf={catOf} />)}
            </ul>
          )}
        </Card>
      </div>

      {alerts.some((a) => a.resolvedAt) && (
        <Card className="mt-6">
          <h2 className="mb-3 font-semibold">{tr('إنذارات أُغلقت خلال 30 يوماً')}</h2>
          <ul className="divide-y divide-line text-sm">
            {alerts.filter((a) => a.resolvedAt).map((a) => (
              <li key={a.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2.5">
                <CheckCircle2 className="size-4 text-emerald-600" aria-hidden />
                <span className="font-medium">{a.area.name}</span>
                <LevelChip level={a.peakLevel} />
                <span className="text-muted">{tr('فُتح')}{' '}{timeAgo(a.openedAt)} · {tr('أُغلق')}{' '}{timeAgo(a.resolvedAt!)}</span>
                {a.note && <span className="w-full text-ink-2">«{a.note}»</span>}
              </li>
            ))}
          </ul>
        </Card>
      )}

      <Method weights={q.data!.method.weights} catOf={catOf} />
      {ack && <AckModal alert={ack} onClose={() => setAck(null)} />}
    </>
  );
}

function LevelChip({ level }: { level: Level | null }) {
  const s = LEVEL_STYLE[level ?? 'NONE'];
  return <span className={cx('inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold', s.chip)}><span className="size-1.5 rounded-full" style={{ background: s.hex }} aria-hidden />{s.label()}</span>;
}

function AlertCard({ alert, onAck }: { alert: HealthAlert; onAck?: () => void }) {
  const hz = HAZARD();
  const danger = alert.level === 'ALERT';
  return (
    <div className={cx('rounded-card border p-5 shadow-card', danger ? 'border-red-200 bg-red-50/70 dark:border-red-900/60 dark:bg-red-950/20' : 'border-orange-200 bg-orange-50/70 dark:border-orange-900/60 dark:bg-orange-950/20')} role="alert">
      <div className="flex flex-wrap items-start gap-3">
        <span className={cx('flex size-11 shrink-0 items-center justify-center rounded-xl text-white', danger ? 'bg-red-600' : 'bg-orange-500')}><HeartPulse className="size-6" /></span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-lg font-bold">{alert.area.name}</h3>
            <LevelChip level={alert.level} />
            <span className="text-xs text-muted">{tr('مؤشر الخطر')}{' '}<b className="tabular-nums">{numberFormat.format(alert.score)}</b> · {tr('منذ')}{' '}{timeAgo(alert.openedAt)}</span>
          </div>
          <ul className="mt-3 space-y-2">
            {alert.hazards.map((h) => {
              const { Icon, label, action } = hz[h];
              return (
                <li key={h} className="flex gap-2.5 text-sm">
                  <Icon className="mt-0.5 size-4 shrink-0" aria-hidden />
                  <span><b>{label}:</b>{' '}{action}</span>
                </li>
              );
            })}
          </ul>
          {alert.acknowledgedAt ? (
            <p className="mt-3 flex items-start gap-2 rounded-lg bg-surface/80 p-2.5 text-sm"><CheckCircle2 className="mt-0.5 size-4 shrink-0 text-emerald-600" aria-hidden />
              <span><b>{alert.acknowledgedBy?.name ?? tr('الفريق')}</b>{' '}({timeAgo(alert.acknowledgedAt)}): {alert.note}</span></p>
          ) : onAck ? <Button size="sm" className="mt-3" onClick={onAck}>{tr('استلمنا: سجّل ما تفعلونه')}</Button>
            : <p className="mt-3 text-sm text-muted">{tr('بانتظار استلام فريق الجهة المسؤولة.')}</p>}
        </div>
      </div>
    </div>
  );
}

function AreaRow({ risk, catOf }: { risk: AreaRisk; catOf: (c: string) => CategoryLite | undefined }) {
  const s = LEVEL_STYLE[risk.level ?? 'NONE'];
  return (
    <li className="px-5 py-3.5">
      <div className="flex items-center gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-medium">{risk.area.name}</span>
            <LevelChip level={risk.level} />
            {risk.rising && <span className="inline-flex items-center gap-0.5 text-xs font-semibold text-red-600"><ArrowUpRight className="size-3.5" />{tr('في ازدياد')}</span>}
          </div>
          <p className="text-xs text-muted">{t(`areaTypes.${risk.area.type}`)}{risk.area.organization ? ` · ${risk.area.organization}` : ''}</p>
        </div>
        <div className="w-24 shrink-0" title={tr('آخر 14 يوماً')}><Sparkline values={risk.daily} color={s.hex} /></div>
        <span className="w-10 text-end text-lg font-bold tabular-nums">{numberFormat.format(risk.score)}</span>
      </div>
      {Object.keys(risk.signals).length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {Object.entries(risk.signals).map(([code, n]) => {
            const c = catOf(code);
            return (
              <span key={code} className="inline-flex items-center gap-1.5 rounded-full bg-surface-2 py-0.5 ps-0.5 pe-2 text-xs">
                <CategoryIcon icon={c?.icon} color={c?.color ?? '#64748b'} size="sm" />{c ? categoryName(c) : code}{' '}<b className="tabular-nums">{numberFormat.format(n)}</b>
              </span>
            );
          })}
          {risk.combined && <span className="rounded-full bg-red-50 px-2 py-0.5 text-xs font-semibold text-red-700 dark:bg-red-950/40 dark:text-red-300">{tr('صرف + مياه شرب: خطر تلوث ×1.5')}</span>}
        </div>
      )}
    </li>
  );
}

function AckModal({ alert, onClose }: { alert: HealthAlert; onClose: () => void }) {
  const qc = useQueryClient();
  const [note, setNote] = useState('');
  const errors = useFormErrors();
  const save = useMutation({
    mutationFn: () => post(`/review/health/alerts/${alert.id}/acknowledge`, { note }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['review', 'health'] }); onClose(); },
    onError: errors.fromApi,
    meta: { success: tr('سُجّل الاستلام.') },
  });
  return (
    <Modal title={tr('استلام إنذار {0}', alert.area.name)} onClose={onClose}>
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
        <p className="text-sm text-ink-2">{tr('اكتب ما تفعلونه حيال الإنذار، ليراه باقي الفريق ومدير النظام.')}</p>
        {errors.general && <Alert tone="error">{errors.general}</Alert>}
        <TextArea label={tr('الإجراء المتخذ')} value={note} error={errors.fields.note} placeholder={tr('مثال: أُرسل فريق صيانة الصرف وصهريج مياه معقّمة')}
          onChange={(e) => setNote(e.target.value)} />
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>{t('common.cancel')}</Button>
          <Button type="submit" loading={save.isPending}>{tr('سجّل')}</Button>
        </div>
      </form>
    </Modal>
  );
}

/** How the score is calculated, in plain words: anyone (a reviewer, a committee) can check an alert by hand. */
function Method({ weights, catOf }: { weights: Record<string, number>; catOf: (c: string) => CategoryLite | undefined }) {
  return (
    <details className="group mt-6 rounded-card border border-line bg-surface p-5 shadow-card">
      <summary className="flex cursor-pointer list-none items-center gap-2 font-semibold"><Info className="size-4 text-brand-600" />{tr('كيف يُحسب مؤشر الخطر؟')}</summary>
      <div className="mt-4 grid gap-6 text-sm text-ink-2 lg:grid-cols-2">
        <ol className="list-decimal space-y-2 ps-5">
          <li>{tr('نأخذ بلاغات آخر 7 أيام في المنطقة (دون المرفوضة والمكررة). المشكلة التي حُلّت تُحسب بـ 30% فقط.')}</li>
          <li>{tr('لكل بلاغ وزن حسب نوعه، يُضرب في خطورته (منخفضة ×0.5، متوسطة ×1، عالية ×1.5، حرجة ×2)، ويزيد 25% لكل تأكيد من الجيران حتى 4.')}</li>
          <li>{tr('إذا اجتمع تسرّب صرف ومشكلة في مياه الشرب في المنطقة نفسها: ×1.5 (خطر تلوث المياه).')}</li>
          <li>{tr('في المخيمات ومواقع النزوح: ×1.3 (الاكتظاظ يسرّع انتشار المرض).')}</li>
          <li>{tr('المستويات: مراقبة من 3، تحذير من 6، إنذار من 12 (أو من 8 مع ثلاثة أنواع مختلفة). «في ازدياد» إذا تضاعف المؤشر عن متوسط الأسابيع الأربعة السابقة.')}</li>
          <li>{tr('يُفحص كل 30 دقيقة. عند «تحذير» يُفتح إنذار ويُبلَّغ فريق المنطقة ومدير النظام بكل القنوات، ويُغلق تلقائياً حين تهدأ المنطقة.')}</li>
        </ol>
        <div>
          <p className="mb-2 font-medium text-ink">{tr('أوزان الأنواع')}</p>
          <ul className="space-y-1.5">
            {Object.entries(weights).sort((a, b) => b[1] - a[1]).map(([code, w]) => {
              const c = catOf(code);
              return (
                <li key={code} className="flex items-center gap-2">
                  <CategoryIcon icon={c?.icon} color={c?.color ?? '#64748b'} size="sm" />
                  <span className="flex-1">{c ? categoryName(c) : code}</span>
                  <span className="h-1.5 w-24 overflow-hidden rounded-full bg-surface-2"><span className="block h-full rounded-full" style={{ width: `${(w / 3) * 100}%`, background: c?.color }} /></span>
                  <b className="w-8 text-end tabular-nums">{numberFormat.format(w)}</b>
                </li>
              );
            })}
          </ul>
          <p className="mt-3 text-xs text-muted">{tr('مبني على منطق «عوامل الخطر البيئية» في إرشادات منظمة الصحة العالمية ومعايير اسفير للمياه والصرف الصحي. هو مؤشر مبكر للتدخل، وليس تشخيصاً طبياً.')}</p>
        </div>
      </div>
    </details>
  );
}

/** Frames every area of the team once, so the map opens on what matters. */
function FitAreas({ polygons }: { polygons: GeoJSON.GeoJsonObject[] }) {
  const map = useMap();
  const done = useRef(false);
  useEffect(() => {
    if (done.current || polygons.length === 0) return;
    done.current = true;
    map.fitBounds(L.geoJSON(polygons as unknown as GeoJSON.FeatureCollection['features']).getBounds(), { padding: [24, 24], maxZoom: 15 });
  }, [map, polygons]);
  return null;
}
