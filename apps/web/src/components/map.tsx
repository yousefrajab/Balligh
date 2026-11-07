/** Leaflet building blocks. Maps are rendered left-to-right (dir="ltr") because Leaflet's controls assume LTR. */
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { Crosshair, Loader2 } from 'lucide-react';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { MapContainer, Marker, TileLayer, useMap, useMapEvents } from 'react-leaflet';
import { DEFAULT_CENTER, DEFAULT_ZOOM } from '../lib/reports';
import { cx } from './ui';

export function BaseMap({ center = DEFAULT_CENTER, zoom = DEFAULT_ZOOM, className, children }: {
  center?: [number, number]; zoom?: number; className?: string; children?: ReactNode;
}) {
  return (
    <div dir="ltr" className={cx('overflow-hidden rounded-card border border-line', className)}>
      <MapContainer center={center} zoom={zoom} scrollWheelZoom className="size-full" attributionControl>
        <TileLayer
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
          maxZoom={19}
        />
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

export type PickedLocation = { latitude: number; longitude: number; accuracy?: number };

/**
 * Pick a point: click/tap on the map or drag the pin; "use my location" asks the browser for GPS.
 * The pin is the exact location (kept private); only a rounded position is ever published.
 */
export function LocationPicker({ value, onChange, className }: { value: PickedLocation | null; onChange: (v: PickedLocation) => void; className?: string }) {
  const [locating, setLocating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [flyTarget, setFlyTarget] = useState<[number, number] | null>(value ? [value.latitude, value.longitude] : null);
  const icon = useMemo(() => pinIcon('#0d9488', 30), []);

  function locate() {
    if (!navigator.geolocation) { setError('المتصفح لا يدعم تحديد الموقع.'); return; }
    setLocating(true);
    setError(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocating(false);
        const v = { latitude: pos.coords.latitude, longitude: pos.coords.longitude, accuracy: pos.coords.accuracy };
        onChange(v);
        setFlyTarget([v.latitude, v.longitude]);
      },
      (err) => {
        setLocating(false);
        setError(err.code === err.PERMISSION_DENIED ? 'لم تسمح بالوصول إلى الموقع. اختر الموقع بالنقر على الخريطة.' : 'تعذّر تحديد موقعك. اختر الموقع بالنقر على الخريطة.');
      },
      { enableHighAccuracy: true, timeout: 15_000, maximumAge: 60_000 },
    );
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={locate} disabled={locating}
          className="inline-flex h-10 items-center gap-2 rounded-xl border border-line bg-surface px-4 text-sm font-semibold hover:bg-surface-2 disabled:opacity-60">
          {locating ? <Loader2 className="size-4 animate-spin" /> : <Crosshair className="size-4" />} استخدم موقعي الحالي
        </button>
        <span className="text-sm text-muted">أو انقر على الخريطة لتحديد مكان المشكلة، ويمكنك سحب الدبوس.</span>
      </div>
      {error && <p className="text-sm text-red-600 dark:text-red-400">{error}</p>}
      <BaseMap className={cx('h-80', className)} center={value ? [value.latitude, value.longitude] : DEFAULT_CENTER} zoom={value ? 17 : DEFAULT_ZOOM}>
        <ClickToPick onPick={(lat, lng) => onChange({ latitude: lat, longitude: lng })} />
        <FlyTo position={flyTarget} />
        {value && (
          <Marker position={[value.latitude, value.longitude]} icon={icon} draggable
            eventHandlers={{ dragend: (e) => { const p = (e.target as L.Marker).getLatLng(); onChange({ latitude: p.lat, longitude: p.lng }); } }} />
        )}
      </BaseMap>
      {value && (
        <p className="text-xs text-muted" dir="ltr">
          {value.latitude.toFixed(5)}, {value.longitude.toFixed(5)}{value.accuracy ? ` (±${Math.round(value.accuracy)} m)` : ''}
        </p>
      )}
    </div>
  );
}

function ClickToPick({ onPick }: { onPick: (lat: number, lng: number) => void }) {
  useMapEvents({ click: (e) => onPick(e.latlng.lat, e.latlng.lng) });
  return null;
}
