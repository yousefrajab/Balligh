import { useQuery } from '@tanstack/react-query';
import L from 'leaflet';
import 'leaflet.markercluster/dist/MarkerCluster.css';
import 'leaflet.markercluster/dist/MarkerCluster.Default.css';
import { ArrowLeft, Crosshair, Loader2, LocateFixed, MapPin, Plus } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Circle, Marker, Popup, useMap } from 'react-leaflet';
import MarkerClusterGroup from 'react-leaflet-cluster';
import { Link, useNavigate } from 'react-router';
import { accuracyQuality, BaseMap, usePreciseLocation, type PickedLocation } from '../../components/map';
import { cx } from '../../components/ui';
import { get } from '../../lib/api';
import { DEFAULT_CENTER, distanceMeters, formatDistance, timeAgo, type PublicReport } from '../../lib/reports';
import { numberFormat, LOCALE, tr, categoryName } from '../../i18n';

type Summary = { reports: number; verified: number; closed: number; organizations: number; areas: number };

// Problems are terracotta, solved ones green: the map reads at a glance.
const OPEN = '#d4541c';
const SOLVED = '#337857';
const ME = '#2a78d6';
const dot = (color: string, size: number) => L.divIcon({
  className: '', iconSize: [size, size], iconAnchor: [size / 2, size / 2],
  html: `<span style="display:block;width:${size}px;height:${size}px;border-radius:50%;background:${color};border:2.5px solid #fff;box-shadow:0 1px 4px rgba(0,0,0,.35)"></span>`,
});
const meIcon = L.divIcon({
  className: '', iconSize: [22, 22], iconAnchor: [11, 11],
  html: `<span style="display:block;width:22px;height:22px;border-radius:50%;background:${ME};border:4px solid #fff;box-shadow:0 0 0 2px rgba(42,120,214,.35),0 1px 4px rgba(0,0,0,.4)"></span>`,
});
const openIcon = dot(OPEN, 18);
/** Clusters in the same terracotta as the pins, sized by how many problems they hold. */
const clusterIcon = (cluster: { getChildCount: () => number }) => {
  const n = cluster.getChildCount();
  const size = n < 10 ? 34 : n < 50 ? 40 : 48;
  return L.divIcon({
    className: '', iconSize: [size, size],
    html: `<span style="display:flex;align-items:center;justify-content:center;width:${size}px;height:${size}px;border-radius:50%;background:${OPEN};color:#fff;font:600 13px 'IBM Plex Sans Arabic',sans-serif;border:3px solid rgba(255,255,255,.9);box-shadow:0 1px 5px rgba(0,0,0,.35)">${new Intl.NumberFormat(LOCALE).format(n)}</span>`,
  });
};
const solvedIcon = dot(SOLVED, 16);

/**
 * Home = the map around you (design direction A, "field tool"): your position with its accuracy, the
 * published problems nearby, and one action: report a problem here. Everything else is below the fold.
 */
export function HomePage() {
  const navigate = useNavigate();
  const [me, setMe] = useState<PickedLocation | null>(null);
  const gps = usePreciseLocation(setMe);
  const reports = useQuery({ queryKey: ['public', 'reports', 'home'], queryFn: () => get<{ reports: PublicReport[] }>('/public/reports') });
  const summary = useQuery({ queryKey: ['public', 'summary'], queryFn: () => get<Summary>('/public/stats/summary') });

  // Start locating straight away when the browser already allows it (no permission prompt appears).
  useEffect(() => {
    navigator.permissions?.query({ name: 'geolocation' as PermissionName }).then((p) => { if (p.state === 'granted') gps.start(); }).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const list = useMemo(() => reports.data?.reports ?? [], [reports.data]);
  const around = useMemo(() => {
    if (!me) return null;
    const open = list
      .filter((r) => r.status === 'VERIFIED' || r.status === 'IN_PROGRESS')
      .map((r) => ({ r, d: distanceMeters(me.latitude, me.longitude, r.latitude, r.longitude) }))
      .sort((a, b) => a.d - b.d);
    return { nearest: open.slice(0, 3), within500: open.filter((x) => x.d <= 500).length };
  }, [list, me]);

  const reportHere = () => {
    const qs = me ? `?lat=${me.latitude.toFixed(7)}&lng=${me.longitude.toFixed(7)}${me.accuracy ? `&acc=${Math.round(me.accuracy)}` : ''}` : '';
    navigate(`/report${qs}`); // visitors report directly; signed-in users are sent to their account wizard
  };
  const quality = me?.accuracy !== undefined ? accuracyQuality(me.accuracy) : null;

  return (
    <>
      <section className="relative h-[calc(100dvh-4rem)] min-h-[540px] lg:flex">
        {/* The map */}
        <div className="absolute inset-0 lg:relative lg:flex-1">
          <BaseMap satellite className="isolate size-full rounded-none border-0" center={DEFAULT_CENTER} zoom={12}>
            <MarkerClusterGroup chunkedLoading showCoverageOnHover={false} maxClusterRadius={40} iconCreateFunction={clusterIcon}>
              {list.map((r) => (
                <Marker key={r.reference} position={[r.latitude, r.longitude]} icon={r.status === 'CLOSED' ? solvedIcon : openIcon}>
                  <Popup>
                    <div dir="rtl" className="w-52 font-sans">
                      <p className="!m-0 font-semibold">{categoryName(r.category) ?? tr('مشكلة')}</p>
                      <p className="!my-1 text-sm">{r.summary}</p>
                      <p className="!m-0 text-xs text-muted">{r.status === 'CLOSED' ? tr('تم حلّها') : tr('قائمة')} · {timeAgo(r.createdAt)}</p>
                      <Link to={`/reports/${r.reference}`} className="mt-1 inline-block text-sm font-semibold !text-brand-700">{tr('التفاصيل')}</Link>
                    </div>
                  </Popup>
                </Marker>
              ))}
            </MarkerClusterGroup>
            {me && (
              <>
                {me.accuracy !== undefined && <Circle center={[me.latitude, me.longitude]} radius={me.accuracy} pathOptions={{ color: ME, weight: 1, fillOpacity: 0.1 }} />}
                <Marker position={[me.latitude, me.longitude]} icon={meIcon} zIndexOffset={1000} />
              </>
            )}
            <FollowMe me={me} />
          </BaseMap>

          {/* Locate me, under Leaflet's zoom buttons */}
          <button type="button" onClick={gps.state === 'locating' ? () => gps.stop() : gps.start} aria-label={tr('حدّد موقعي')} title={tr('حدّد موقعي')}
            className="absolute top-24 left-2.5 z-[500] flex size-11 items-center justify-center rounded-xl bg-surface text-brand-700 shadow-md ring-1 ring-line dark:text-brand-300">
            {gps.state === 'locating' ? <Loader2 className="size-5 animate-spin" /> : <LocateFixed className="size-5" />}
          </button>
        </div>

        {/* The sheet: one action, and what is around you */}
        <aside id="home-sheet" className="absolute inset-x-0 bottom-0 z-[600] max-h-[70%] overflow-y-auto rounded-t-3xl bg-surface p-4 shadow-[0_-8px_24px_rgba(0,0,0,.14)] sm:p-5 lg:static lg:max-h-none lg:w-[400px] lg:shrink-0 lg:rounded-none lg:border-s lg:border-line lg:shadow-none">
          <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-line lg:hidden" aria-hidden />
          <h1 className="text-lg font-bold lg:text-2xl">{tr('شاهدت مشكلة في حيّك أو مخيمك؟')}</h1>
          <p className="mt-1 hidden text-ink-2 lg:block">{tr('صوّرها وحدّد مكانها بدقة، وتصل إلى المنظمة المسؤولة عن المنطقة لتراجعها وتتابعها.')}</p>

          <button type="button" onClick={reportHere}
            className="mt-3 flex h-14 w-full items-center justify-center gap-2 rounded-2xl bg-brand-700 text-lg font-bold text-white hover:bg-brand-800 active:scale-[.99] dark:bg-brand-500 dark:hover:bg-brand-400">
            <Plus className="size-6" /> {me ? tr('بلّغ عن مشكلة هنا') : tr('بلّغ عن مشكلة')}
          </button>

          <div className="mt-3 min-h-6 text-sm" aria-live="polite">
            {gps.state === 'locating' && (
              <p className="flex items-center gap-2 text-ink-2"><Loader2 className="size-4 animate-spin" />
                {tr('جارٍ تحديد موقعك')}{gps.best !== null ? <> · <bdi dir="ltr">±{numberFormat.format(Math.round(gps.best))}</bdi>{' '}{tr('م')}</> : '…'}</p>
            )}
            {gps.state !== 'locating' && me && quality && (
              <p className={cx('flex flex-wrap items-center gap-x-2', quality.tone)}><MapPin className="size-4" />
                {tr('موقعك بدقة')}{' '}{quality.label} · <bdi dir="ltr">±{numberFormat.format(Math.round(me.accuracy!))}</bdi>{' '}{tr('م')}
                {around && <span className="text-ink-2">· {around.within500 ? tr('{0} مشكلة قائمة ضمن 500 م', numberFormat.format(around.within500)) : tr('لا مشكلات منشورة قربك')}</span>}
              </p>
            )}
            {!me && gps.state !== 'locating' && (
              <button type="button" onClick={gps.start} className="flex items-center gap-2 font-semibold text-brand-700 dark:text-brand-300">
                <Crosshair className="size-4" />{' '}{tr('أظهر المشكلات القريبة مني')}
              </button>
            )}
            {gps.error && <p className="mt-1 text-red-600 dark:text-red-400">{gps.error}</p>}
          </div>

          {!!around?.nearest.length && (
            <ul className="mt-3 space-y-2">
              {around.nearest.map(({ r, d }) => (
                <li key={r.reference}>
                  <Link to={`/reports/${r.reference}`} className="flex items-center gap-3 rounded-xl bg-surface-2 p-2.5 hover:bg-brand-50 dark:hover:bg-brand-900/30">
                    <span className="size-2.5 shrink-0 rounded-full" style={{ background: OPEN }} aria-hidden />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-semibold">{categoryName(r.category) ?? tr('مشكلة')}</span>
                      <span className="block truncate text-xs text-muted">{r.summary}</span>
                    </span>
                    <span className="shrink-0 text-xs font-semibold text-ink-2">{formatDistance(d)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}

          <div className="mt-4 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
            <span className="inline-flex items-center gap-1.5"><span className="size-2.5 rounded-full" style={{ background: OPEN }} />{' '}{tr('مشكلة قائمة')}</span>
            <span className="inline-flex items-center gap-1.5"><span className="size-2.5 rounded-full" style={{ background: SOLVED }} />{' '}{tr('تم حلّها')}</span>
            <span className="inline-flex items-center gap-1.5"><span className="size-2.5 rounded-full" style={{ background: ME }} />{' '}{tr('أنت')}</span>
          </div>

          {summary.data && (
            <dl className="mt-5 hidden grid-cols-3 gap-2 border-t border-line pt-4 text-center lg:grid">
              <Fact label={tr('مشكلة موثّقة')} value={summary.data.verified} />
              <Fact label={tr('تم حلّها')} value={summary.data.closed} />
              <Fact label={tr('منظمة تتابع')} value={summary.data.organizations} />
            </dl>
          )}
        </aside>
      </section>

      {/* Below the fold: short, plain explanation */}
      <section className="mx-auto max-w-5xl px-4 py-14 sm:px-6">
        <div className="grid gap-10 md:grid-cols-[1fr_1.4fr]">
          <div>
            <h2 className="text-2xl font-bold">{tr('كيف يصل بلاغك؟')}</h2>
            <p className="mt-2 text-ink-2">{tr('لا يُنشر شيء دون مراجعة، ولا يظهر اسمك ولا موقعك الدقيق لأحد غير المراجعين.')}</p>
            <Link to="/how-it-works" className="mt-4 inline-flex items-center gap-1 font-semibold text-brand-700 dark:text-brand-300">{tr('التفاصيل')}{' '}<ArrowLeft className="flip-ltr size-4" /></Link>
          </div>
          <ol className="space-y-5">
            {[
              [tr('صوّر وحدّد المكان'), tr('صورة واحدة ووصف قصير، والموقع من GPS جوالك بدقة أمتار.')],
              [tr('يُصنَّف ويُرتَّب'), tr('يُقترح نوع المشكلة وخطورتها، ويُجمع ما يتكرر عن المكان نفسه.')],
              [tr('تراجعه المنظمة المسؤولة'), tr('بلدية أو جمعية أو لجنة المخيم، فتوثّقه وتتابعه حتى الإغلاق.')],
              [tr('تصلك كل خطوة'), tr('إشعار عند المراجعة والتوثيق والحل.')],
            ].map(([title, text], i) => (
              <li key={title} className="flex gap-4">
                <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-brand-700 font-bold text-white dark:bg-brand-500">{numberFormat.format(i + 1)}</span>
                <span><span className="block font-semibold">{title}</span><span className="block text-ink-2">{text}</span></span>
              </li>
            ))}
          </ol>
        </div>

        <div className="mt-14 flex flex-col gap-4 border-t border-line pt-8 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-ink-2"><b className="text-ink">{tr('بلدية أو جمعية أو لجنة مخيم؟')}</b>{' '}{tr('استقبل بلاغات مناطقك مرتبة حسب الأولوية.')}</p>
          <Link to="/contact" className="inline-flex h-11 shrink-0 items-center justify-center rounded-xl border border-line bg-surface px-5 font-semibold hover:bg-surface-2">{tr('انضم كمنظمة')}</Link>
        </div>
      </section>
    </>
  );
}

function Fact({ label, value }: { label: string; value: number }) {
  return (
    <div>
      <dd className="text-xl font-bold tabular-nums">{numberFormat.format(value)}</dd>
      <dt className="text-xs text-muted">{label}</dt>
    </div>
  );
}

/**
 * Centre on you once we know where you are, zooming in as the accuracy improves. On phones the sheet
 * covers the bottom of the map, so you are centred in the part that is still visible above it.
 */
function FollowMe({ me }: { me: PickedLocation | null }) {
  const map = useMap();
  const settled = useRef(false);
  useEffect(() => {
    if (!me || settled.current) return;
    const acc = me.accuracy ?? 50;
    const sheet = window.innerWidth < 1024 ? document.getElementById('home-sheet')?.offsetHeight ?? 0 : 0;
    const area = L.latLng(me.latitude, me.longitude).toBounds(Math.max(acc * 3, 120));
    map.flyToBounds(area, { paddingTopLeft: [16, 16], paddingBottomRight: [16, sheet + 16], maxZoom: acc <= 30 ? 18 : 16, duration: 0.8 });
    if (acc <= 30) settled.current = true;
  }, [map, me]);
  return null;
}
