/** Exact position (satellite view, accuracy circle) and open reports nearby. */
import {
  MapPin } from 'lucide-react';
import { useMemo } from 'react';
import { Circle, Marker, Tooltip } from 'react-leaflet';
import { Link } from 'react-router';
import { BaseMap, pinIcon } from '../../../components/map';
import { CategoryChip, StatusBadge } from '../../../components/report';
import { Card } from '../../../components/ui';
import type { ReviewDetails } from '../../../lib/review';
import { numberFormat, t, tr } from '../../../i18n';

export function LocationCard({ d }: { d: ReviewDetails }) {
  const { report, nearby } = d;
  const pos: [number, number] = [report.latitude, report.longitude];
  const main = useMemo(() => pinIcon(report.category?.color ?? '#225f44', 34), [report.category?.color]);
  const other = useMemo(() => pinIcon('#94a3b8', 22), []);
  return (
    <Card>
      <h2 className="mb-3 flex items-center gap-2 text-lg font-semibold"><MapPin className="size-5 text-brand-600" />{' '}{tr('الموقع الدقيق')}</h2>
      <BaseMap satellite center={pos} zoom={18} className="h-72">
        {report.accuracyMeters ? <Circle center={pos} radius={report.accuracyMeters} pathOptions={{ color: '#225f44', weight: 1, fillOpacity: 0.12 }} /> : null}
        {nearby.map((n) => (
          <Marker key={n.id} position={[n.latitude, n.longitude]} icon={other}>
            <Tooltip>{n.reference} · {numberFormat.format(n.distanceMeters)}{' '}{tr('م')}</Tooltip>
          </Marker>
        ))}
        <Marker position={pos} icon={main} zIndexOffset={1000}><Tooltip>{report.reference}{' '}{tr('(هذا البلاغ)')}</Tooltip></Marker>
      </BaseMap>
      <p className="mt-2 text-sm text-muted" dir="ltr">
        {report.latitude.toFixed(6)}, {report.longitude.toFixed(6)}
        {report.accuracyMeters ? ` ±${report.accuracyMeters}m` : ''}
      </p>
      <p className="text-sm text-muted">{report.area ? `${report.area.name} (${t(`areaTypes.${report.area.type}`)})` : tr('خارج المناطق المعرّفة')}</p>

      <h3 className="mt-5 mb-2 font-semibold">{tr('بلاغات مفتوحة قريبة (')}{numberFormat.format(nearby.length)})</h3>
      {nearby.length === 0 ? (
        <p className="text-sm text-muted">{tr('لا توجد بلاغات مفتوحة قريبة. غالباً ليس مكرراً.')}</p>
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
                <span className="shrink-0 text-xs text-muted">{numberFormat.format(n.distanceMeters)}{' '}{tr('م')}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

// ───────── Category + severity ─────────
