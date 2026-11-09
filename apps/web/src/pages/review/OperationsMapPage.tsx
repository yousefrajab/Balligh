import { PRIORITY_LEVELS, REPORT_STATUSES, type PriorityLevel, type ReportStatus } from '@balligh/shared';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import L from 'leaflet';
import 'leaflet.heat';
import 'leaflet.markercluster/dist/MarkerCluster.css';
import 'leaflet.markercluster/dist/MarkerCluster.Default.css';
import { Flame, MapPin, Users } from 'lucide-react';
import { useEffect, useMemo, useRef } from 'react';
import { GeoJSON, Marker, Popup, useMap } from 'react-leaflet';
import MarkerClusterGroup from 'react-leaflet-cluster';
import { Link, useSearchParams } from 'react-router';
import { BaseMap, pinIcon } from '../../components/map';
import { CategoryChip, PriorityBadge, StatusBadge } from '../../components/report';
import { Alert, cx, PageHeader } from '../../components/ui';
import { get } from '../../lib/api';
import { PRIORITY_COLOR, timeAgo, type Category } from '../../lib/reports';
import type { MapPoint, ReviewArea } from '../../lib/review';
import { errorText, numberFormat, t, tr, categoryName } from '../../i18n';

const DEFAULT_STATUSES: ReportStatus[] = ['NEW', 'UNDER_REVIEW', 'VERIFIED', 'IN_PROGRESS'];
const PERIODS = [
  { value: '', label: tr('كل الفترات') },
  { value: '7', label: tr('آخر 7 أيام') },
  { value: '30', label: tr('آخر 30 يوماً') },
  { value: '90', label: tr('آخر 90 يوماً') },
];
const SIZE: Record<PriorityLevel, number> = { LOW: 16, MEDIUM: 20, HIGH: 24, URGENT: 28 };

/**
 * SPEC page 28: every report in the reviewer's areas at its exact position.
 * Two views: pins coloured by priority (clustered), or a heat map of density weighted by priority.
 */
export function OperationsMapPage() {
  const [params, setParams] = useSearchParams();
  const view = params.get('view') === 'heat' ? 'heat' : 'pins';
  const statuses = params.get('statuses') !== null ? (params.get('statuses')!.split(',').filter(Boolean) as ReportStatus[]) : DEFAULT_STATUSES;
  const category = params.get('category') ?? '';
  const priority = params.get('priority') ?? '';
  const days = params.get('days') ?? '';

  function update(changes: Record<string, string | null>) {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(changes)) { if (v === null) next.delete(k); else next.set(k, v); }
    setParams(next, { replace: true });
  }
  function toggleStatus(s: ReportStatus) {
    const next = statuses.includes(s) ? statuses.filter((x) => x !== s) : [...statuses, s];
    update({ statuses: next.join(',') });
  }

  const qs = new URLSearchParams();
  if (statuses.length) qs.set('statuses', statuses.join(','));
  if (category) qs.set('category', category);
  if (priority) qs.set('priority', priority);
  if (days) qs.set('from', new Date(Date.now() - Number(days) * 86_400_000).toISOString().slice(0, 10));

  const q = useQuery({ queryKey: ['review', 'map', qs.toString()], queryFn: () => get<{ points: MapPoint[]; truncated: boolean }>(`/review/map?${qs}`), placeholderData: keepPreviousData, enabled: statuses.length > 0 });
  const areas = useQuery({ queryKey: ['review', 'areas'], queryFn: () => get<{ areas: ReviewArea[] }>('/review/areas') });
  const categories = useQuery({ queryKey: ['public', 'categories'], queryFn: () => get<{ categories: Category[] }>('/public/categories') });
  const points = useMemo(() => (statuses.length ? q.data?.points ?? [] : []), [statuses.length, q.data]);

  const byPriority = useMemo(() => {
    const c: Record<PriorityLevel, number> = { LOW: 0, MEDIUM: 0, HIGH: 0, URGENT: 0 };
    for (const p of points) c[p.priorityLevel]++;
    return c;
  }, [points]);

  return (
    <>
      <PageHeader title={tr('خريطة العمليات')} subtitle={tr('البلاغات في مناطقك بمواقعها الدقيقة. الخريطة الحرارية تُظهر أين تتركز المشكلات.')} />

      <div className="mb-4 flex flex-col gap-3 rounded-card border border-line bg-surface p-4">
        <div className="flex flex-wrap items-center gap-2">
          <div className="me-2 inline-flex rounded-xl bg-surface-2 p-1" role="tablist" aria-label={tr('نوع العرض')}>
            <ViewTab active={view === 'pins'} onClick={() => update({ view: null })} Icon={MapPin} label={tr('نقاط')} />
            <ViewTab active={view === 'heat'} onClick={() => update({ view: 'heat' })} Icon={Flame} label={tr('حرارية')} />
          </div>
          {REPORT_STATUSES.map((s) => (
            <button key={s} type="button" aria-pressed={statuses.includes(s)} onClick={() => toggleStatus(s)}
              className={cx('rounded-full px-3 py-1 text-sm font-medium ring-1', statuses.includes(s) ? 'bg-brand-600 text-white ring-brand-600' : 'bg-surface text-ink-2 ring-line')}>
              {t(`status.${s}`)}
            </button>
          ))}
        </div>
        <div className="grid gap-2 sm:grid-cols-3">
          <select aria-label={tr('الفئة')} value={category} onChange={(e) => update({ category: e.target.value || null })} className="h-10 rounded-xl border border-line bg-surface px-3 text-sm">
            <option value="">{tr('كل الفئات')}</option>
            {categories.data?.categories.map((c) => <option key={c.code} value={c.code}>{categoryName(c)}</option>)}
          </select>
          <select aria-label={tr('الأولوية')} value={priority} onChange={(e) => update({ priority: e.target.value || null })} className="h-10 rounded-xl border border-line bg-surface px-3 text-sm">
            <option value="">{tr('كل مستويات الأولوية')}</option>
            {[...PRIORITY_LEVELS].reverse().map((p) => <option key={p} value={p}>{t(`priority.${p}`)}</option>)}
          </select>
          <select aria-label={tr('الفترة')} value={days} onChange={(e) => update({ days: e.target.value || null })} className="h-10 rounded-xl border border-line bg-surface px-3 text-sm">
            {PERIODS.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
          </select>
        </div>
      </div>

      {q.isError && <div className="mb-4"><Alert tone="error">{errorText(q.error)}</Alert></div>}
      {q.data?.truncated && <div className="mb-4"><Alert tone="info">{tr('تُعرض أحدث 3000 بلاغ فقط. ضيّق التصفية لرؤية الباقي.')}</Alert></div>}

      <div className="relative">
        <BaseMap className={cx('h-[65vh] min-h-[420px]', q.isFetching && 'opacity-80')}>
          {areas.data?.areas.map((a) => a.polygon && (
            <GeoJSON key={a.id} data={a.polygon} style={{ color: a.type === 'NEIGHBORHOOD' ? '#225f44' : '#7c3aed', weight: 2, fillOpacity: 0.04, dashArray: '6 4' }}>
              <Popup>{a.name} · {t(`areaTypes.${a.type}`)}{a.organization ? ` · ${a.organization.name}` : ''}</Popup>
            </GeoJSON>
          ))}
          {view === 'heat' ? <HeatLayer points={points} /> : <Pins points={points} />}
          <FitOnce points={points} />
        </BaseMap>

        <div className="pointer-events-none absolute bottom-3 start-3 z-[500] rounded-xl bg-surface/95 p-3 text-xs shadow-md ring-1 ring-line">
          <p className="mb-1.5 font-semibold">{tr('{0} بلاغ', numberFormat.format(points.length))}</p>
          {view === 'pins' ? (
            <ul className="space-y-1">
              {[...PRIORITY_LEVELS].reverse().map((p) => (
                <li key={p} className="flex items-center gap-2">
                  <span className="size-2.5 rounded-full" style={{ background: PRIORITY_COLOR[p] }} /> {t(`priority.${p}`)}
                  <span className="ms-auto ps-3 tabular-nums text-muted">{numberFormat.format(byPriority[p])}</span>
                </li>
              ))}
            </ul>
          ) : (
            <div>
              <div className="h-2 w-36 rounded-full" style={{ background: 'linear-gradient(to left, #3b82f6, #22c55e, #eab308, #f97316, #dc2626)' }} />
              <div className="mt-1 flex justify-between text-muted"><span>{tr('أقل')}</span><span>{tr('أكثر وأخطر')}</span></div>
            </div>
          )}
        </div>
      </div>
    </>
  );
}

function ViewTab({ active, onClick, Icon, label }: { active: boolean; onClick: () => void; Icon: typeof MapPin; label: string }) {
  return (
    <button type="button" role="tab" aria-selected={active} onClick={onClick}
      className={cx('inline-flex items-center gap-1.5 rounded-lg px-3 py-1 text-sm font-medium', active ? 'bg-surface text-ink shadow-sm' : 'text-ink-2')}>
      <Icon className="size-4" /> {label}
    </button>
  );
}

function Pins({ points }: { points: MapPoint[] }) {
  const icons = useMemo(() => Object.fromEntries(PRIORITY_LEVELS.map((p) => [p, pinIcon(PRIORITY_COLOR[p], SIZE[p])])) as Record<PriorityLevel, L.DivIcon>, []);
  return (
    <MarkerClusterGroup chunkedLoading showCoverageOnHover={false} maxClusterRadius={40}>
      {points.map((p) => (
        <Marker key={p.id} position={[p.latitude, p.longitude]} icon={icons[p.priorityLevel]} zIndexOffset={p.priorityScore * 10}>
          <Popup>
            <div dir="rtl" className="w-60 space-y-1.5 font-sans">
              <div className="flex flex-wrap items-center gap-1.5"><StatusBadge status={p.status} /><PriorityBadge level={p.priorityLevel} score={p.priorityScore} /></div>
              <CategoryChip category={p.category} />
              <p className="!my-1 text-sm text-ink-2">{p.summary}</p>
              <p className="!my-0 flex items-center gap-3 text-xs text-muted">
                <span>{timeAgo(p.createdAt)}</span>
                {p.confirmationsCount > 0 && <span className="inline-flex items-center gap-1"><Users className="size-3" /> {numberFormat.format(p.confirmationsCount)}</span>}
                <span dir="ltr">{p.reference}</span>
              </p>
              <Link to={`/app/review/${p.id}`} className="inline-block text-sm font-semibold !text-brand-700">{tr('فتح للمراجعة ←')}</Link>
            </div>
          </Popup>
        </Marker>
      ))}
    </MarkerClusterGroup>
  );
}

/** Density of reports, each weighted by its priority (an urgent report counts more than a minor one). */
function HeatLayer({ points }: { points: MapPoint[] }) {
  const map = useMap();
  useEffect(() => {
    const layer = L.heatLayer(points.map((p) => [p.latitude, p.longitude, 0.3 + (p.priorityScore / 100) * 0.7] as L.HeatLatLngTuple), {
      radius: 26, blur: 18, maxZoom: 12, max: 3, minOpacity: 0.25,
      gradient: { 0.2: '#3b82f6', 0.4: '#22c55e', 0.6: '#eab308', 0.8: '#f97316', 1: '#dc2626' },
    }).addTo(map);
    return () => { layer.remove(); };
  }, [map, points]);
  return null;
}

/** Zooms to the reports the first time they load (later filter changes keep the reviewer's view). */
function FitOnce({ points }: { points: MapPoint[] }) {
  const map = useMap();
  const done = useRef(false);
  useEffect(() => {
    if (done.current || points.length === 0) return;
    done.current = true;
    map.fitBounds(L.latLngBounds(points.map((p) => [p.latitude, p.longitude])), { padding: [40, 40], maxZoom: 16 });
  }, [map, points]);
  return null;
}
