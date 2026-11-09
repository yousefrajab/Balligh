/** Leaflet building blocks. Maps are rendered left-to-right (dir="ltr") because Leaflet's controls assume LTR. */
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { Crosshair, Hand, Loader2, Satellite, Square } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Circle, LayersControl, MapContainer, Marker, TileLayer, useMap, useMapEvents } from 'react-leaflet';
import { numberFormat, tr } from '../i18n';
import { DEFAULT_CENTER, DEFAULT_ZOOM } from '../lib/reports';
import { cx } from './ui';

const MAX_ZOOM = 19;

const STREETS = (
  <TileLayer url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" maxZoom={MAX_ZOOM}
    attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' />
);
// Esri World Imagery: aerial photos detailed enough to place a pin on a specific tent, corner or drain.
const SATELLITE = (
  <TileLayer url="https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}" maxZoom={MAX_ZOOM}
    attribution="Imagery &copy; Esri, Maxar, Earthstar Geographics" />
);

/** A map with OpenStreetMap; with `satellite`, a switch between street map and aerial imagery. */
export function BaseMap({ center = DEFAULT_CENTER, zoom = DEFAULT_ZOOM, className, children, satellite = false, startOnSatellite = false }: {
  center?: [number, number]; zoom?: number; className?: string; children?: ReactNode; satellite?: boolean; startOnSatellite?: boolean;
}) {
  return (
    <div dir="ltr" className={cx('overflow-hidden rounded-card border border-line', className)}>
      <MapContainer center={center} zoom={zoom} maxZoom={MAX_ZOOM} scrollWheelZoom className="size-full" attributionControl>
        {satellite ? (
          <LayersControl position="topright">
            <LayersControl.BaseLayer checked={!startOnSatellite} name={tr('خريطة')}>{STREETS}</LayersControl.BaseLayer>
            <LayersControl.BaseLayer checked={startOnSatellite} name={tr('قمر صناعي')}>{SATELLITE}</LayersControl.BaseLayer>
          </LayersControl>
        ) : STREETS}
        {children}
      </MapContainer>
    </div>
  );
}

/** Round pin in the category colour (no image files needed). */
export function pinIcon(color: string, size = 28, ring = '#ffffff') {
  return L.divIcon({
    className: '',
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
    popupAnchor: [0, -size / 2],
    html: `<span style="display:block;width:${size}px;height:${size}px;border-radius:50%;background:${color};border:3px solid ${ring};box-shadow:0 2px 6px rgba(0,0,0,.35)"></span>`,
  });
}

/** Moves the map when the target changes (e.g. after "use my location"). */
export function FlyTo({ position, zoom = 17 }: { position: [number, number] | null; zoom?: number }) {
  const map = useMap();
  useEffect(() => {
    if (position) map.flyTo(position, Math.max(map.getZoom(), zoom), { duration: 0.6 });
  }, [map, position, zoom]);
  return null;
}

export type PickedLocation = {
  latitude: number;
  longitude: number;
  /** Radius in metres within which the true position lies (GPS); absent when the pin was placed by hand. */
  accuracy?: number;
  source?: 'gps' | 'manual';
};

// ───────── Precise location ─────────

/** Stop as soon as a fix is this good; otherwise keep the best one found in TIMEOUT_MS. */
const TARGET_METERS = 10;
const TIMEOUT_MS = 30_000;

export function accuracyQuality(m: number) {
  if (m <= 10) return { label: tr('ممتازة'), tone: 'text-emerald-700 dark:text-emerald-300', bar: 'bg-emerald-500' };
  if (m <= 25) return { label: tr('جيدة'), tone: 'text-emerald-700 dark:text-emerald-300', bar: 'bg-emerald-500' };
  if (m <= 60) return { label: tr('مقبولة'), tone: 'text-amber-700 dark:text-amber-300', bar: 'bg-amber-500' };
  return { label: tr('ضعيفة'), tone: 'text-red-700 dark:text-red-300', bar: 'bg-red-500' };
}

const zoomFor = (accuracy?: number) => (accuracy === undefined || accuracy <= 15 ? 19 : accuracy <= 50 ? 18 : accuracy <= 150 ? 17 : 16);

/**
 * Watches GPS fixes (never a cached position) and keeps the most accurate one. Phones usually report a
 * coarse network fix first and the satellite fix a few seconds later, so a single reading is not enough.
 */
export function usePreciseLocation(onFix: (v: PickedLocation) => void) {
  const [state, setState] = useState<'idle' | 'locating' | 'done' | 'error'>('idle');
  const [error, setError] = useState<string | null>(null);
  const [readings, setReadings] = useState(0);
  const [best, setBest] = useState<number | null>(null);
  const watch = useRef<number | null>(null);
  const timer = useRef<number | null>(null);
  const bestRef = useRef<number | null>(null);

  function stop(final: 'done' | 'error' = 'done') {
    if (watch.current !== null) navigator.geolocation.clearWatch(watch.current);
    if (timer.current !== null) window.clearTimeout(timer.current);
    watch.current = timer.current = null;
    setState(final);
  }

  function start() {
    setError(null);
    if (!window.isSecureContext) {
      setError(tr('المتصفح يمنع تحديد الموقع لأن الصفحة غير آمنة (HTTP). افتح الموقع عبر HTTPS، أو حدّد المكان على الخريطة.'));
      setState('error');
      return;
    }
    if (!navigator.geolocation) { setError(tr('هذا المتصفح لا يدعم تحديد الموقع. حدّد المكان على الخريطة.')); setState('error'); return; }
    bestRef.current = null;
    setBest(null);
    setReadings(0);
    setState('locating');
    const onPosition = (pos: GeolocationPosition) => {
      if (watch.current === null) return; // stopped meanwhile
      setReadings((n) => n + 1);
      const acc = pos.coords.accuracy;
      if (bestRef.current !== null && acc >= bestRef.current) return;
      bestRef.current = acc;
      setBest(acc);
      onFix({ latitude: pos.coords.latitude, longitude: pos.coords.longitude, accuracy: acc, source: 'gps' });
      if (acc <= TARGET_METERS) stop();
    };
    watch.current = navigator.geolocation.watchPosition(
      (pos) => {
        setReadings((n) => n + 1);
        const acc = pos.coords.accuracy;
        if (bestRef.current !== null && acc >= bestRef.current) return;
        bestRef.current = acc;
        setBest(acc);
        onFix({ latitude: pos.coords.latitude, longitude: pos.coords.longitude, accuracy: acc, source: 'gps' });
        if (acc <= TARGET_METERS) stop();
      },
      (err) => {
        if (bestRef.current !== null) return stop(); // keep what we already have
        setError(err.code === err.PERMISSION_DENIED
          ? tr('لم تسمح للموقع بالوصول إلى موقعك. فعّله من إعدادات المتصفح، أو حدّد المكان على الخريطة.')
          : tr('تعذّر الحصول على إشارة الموقع. جرّب في مكان مكشوف، أو حدّد المكان على الخريطة.'));
        stop('error');
      },
      { enableHighAccuracy: true, maximumAge: 0, timeout: TIMEOUT_MS },
    );
    // A one-off request too: some browsers deliver the first watch reading late (or only on movement),
    // especially right after another page stopped its own watch.
    navigator.geolocation.getCurrentPosition(onPosition, () => undefined, { enableHighAccuracy: true, maximumAge: 0, timeout: TIMEOUT_MS });
    timer.current = window.setTimeout(() => stop(bestRef.current === null ? 'error' : 'done'), TIMEOUT_MS);
  }

  useEffect(() => () => {
    if (watch.current !== null) navigator.geolocation.clearWatch(watch.current);
    if (timer.current !== null) window.clearTimeout(timer.current);
  }, []);

  return { state, error, readings, best, start, stop };
}

/**
 * Pick the exact place of a problem: GPS (refined over several readings, with its accuracy circle),
 * then fine-tune by dragging the pin or tapping the map, on the street map or aerial imagery.
 * The pin is the exact location (kept private); only a rounded position is ever published.
 */
export function LocationPicker({ value, onChange, className }: { value: PickedLocation | null; onChange: (v: PickedLocation) => void; className?: string }) {
  const [flyTarget, setFlyTarget] = useState<{ pos: [number, number]; zoom: number } | null>(null);
  const gps = usePreciseLocation((v) => { onChange(v); setFlyTarget({ pos: [v.latitude, v.longitude], zoom: zoomFor(v.accuracy) }); });
  const icon = useMemo(() => pinIcon('#225f44', 30), []);
  const manual = (latitude: number, longitude: number) => {
    if (gps.state === 'locating') gps.stop();
    onChange({ latitude, longitude, source: 'manual' });
  };

  // If the browser already allows location, start right away (no prompt appears).
  useEffect(() => {
    if (value || !navigator.permissions?.query) return;
    navigator.permissions.query({ name: 'geolocation' as PermissionName }).then((p) => { if (p.state === 'granted') gps.start(); }).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const q = value?.accuracy !== undefined ? accuracyQuality(value.accuracy) : null;
  const weak = value?.source === 'gps' && value.accuracy !== undefined && value.accuracy > 25 && gps.state !== 'locating';

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        {gps.state === 'locating' ? (
          <button type="button" onClick={() => gps.stop()}
            className="inline-flex h-11 items-center gap-2 rounded-xl bg-brand-600 px-4 text-sm font-semibold text-white">
            <Loader2 className="size-4 animate-spin" />{' '}{tr('جارٍ تحسين الدقة…')}{' '}<Square className="size-3.5" />{' '}{tr('أوقف')}
          </button>
        ) : (
          <button type="button" onClick={gps.start}
            className="inline-flex h-11 items-center gap-2 rounded-xl border border-line bg-surface px-4 text-sm font-semibold hover:bg-surface-2">
            <Crosshair className="size-4 text-brand-600" /> {value?.source === 'gps' ? tr('أعد تحديد موقعي') : tr('حدّد موقعي بدقة')}
          </button>
        )}
        <span className="inline-flex items-center gap-1.5 text-sm text-muted"><Hand className="size-4" />{' '}{tr('أو انقر على الخريطة واسحب الدبوس إلى المكان الصحيح.')}</span>
      </div>

      {gps.state === 'locating' && (
        <p className="text-sm text-ink-2" role="status">
          {tr('ابقَ في مكانك قليلاً، والأفضل في مكان مكشوف.')}{' '}{gps.best !== null
            ? <>{tr('أفضل دقة حتى الآن')}{' '}<b><bdi dir="ltr">±{numberFormat.format(Math.round(gps.best))}</bdi>{' '}{tr('م')}</b>{' '}{tr('من')}{' '}{numberFormat.format(gps.readings)}{' '}{tr('قراءة.')}</>
            : tr('ننتظر إشارة الموقع…')}
        </p>
      )}
      {gps.error && <p className="text-sm text-red-600 dark:text-red-400" role="alert">{gps.error}</p>}

      <BaseMap satellite className={cx('h-[55vh] min-h-80 sm:h-96', className)} center={value ? [value.latitude, value.longitude] : DEFAULT_CENTER} zoom={value ? zoomFor(value.accuracy) : DEFAULT_ZOOM}>
        <ClickToPick onPick={manual} />
        <FlyTo position={flyTarget?.pos ?? null} zoom={flyTarget?.zoom} />
        {value?.accuracy !== undefined && (
          <Circle center={[value.latitude, value.longitude]} radius={value.accuracy}
            pathOptions={{ color: '#225f44', weight: 1, fillColor: '#337857', fillOpacity: 0.12 }} />
        )}
        {value && (
          <Marker position={[value.latitude, value.longitude]} icon={icon} draggable autoPan
            eventHandlers={{ dragend: (e) => { const p = (e.target as L.Marker).getLatLng(); manual(p.lat, p.lng); } }} />
        )}
      </BaseMap>

      {value && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
          {q ? (
            <span className={cx('font-semibold', q.tone)}>{tr('دقة')}{' '}{q.label} <bdi dir="ltr">±{numberFormat.format(Math.round(value.accuracy!))}</bdi>{' '}{tr('م')}</span>
          ) : (
            <span className="font-semibold text-brand-700 dark:text-brand-300">{tr('حُدّد يدوياً على الخريطة')}</span>
          )}
          <span className="text-muted" dir="ltr">{value.latitude.toFixed(6)}, {value.longitude.toFixed(6)}</span>
        </div>
      )}
      {weak && (
        <p className="flex items-start gap-2 rounded-xl bg-amber-50 p-3 text-sm text-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
          <Satellite className="mt-0.5 size-4 shrink-0" />
          {tr('الدقة محدودة (الحاسوب بلا GPS يقدّر موقعه من شبكة الواي فاي). افتح عرض «قمر صناعي» من زر الطبقات أعلى الخريطة، ثم اسحب الدبوس إلى مكان المشكلة بالضبط.')}
        </p>
      )}
    </div>
  );
}

function ClickToPick({ onPick }: { onPick: (lat: number, lng: number) => void }) {
  useMapEvents({ click: (e) => onPick(e.latlng.lat, e.latlng.lng) });
  return null;
}
