import { useQuery } from '@tanstack/react-query';
import { Filter, Info, Users } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Marker, Popup } from 'react-leaflet';
import MarkerClusterGroup from 'react-leaflet-cluster';
import { Link } from 'react-router';
import { BaseMap, pinIcon } from '../../components/map';
import { CategoryChip, StatusBadge } from '../../components/report';
import { Alert, cx } from '../../components/ui';
import { get } from '../../lib/api';
import { timeAgo, type Category, type PublicReport } from '../../lib/reports';
import { errorText, numberFormat, tr, categoryName } from '../../i18n';
import 'leaflet.markercluster/dist/MarkerCluster.css';
import 'leaflet.markercluster/dist/MarkerCluster.Default.css';

const RANGES = [
  { key: '', label: tr('كل الأوقات') },
  { key: '7', label: tr('آخر 7 أيام') },
  { key: '30', label: tr('آخر 30 يوماً') },
  { key: '90', label: tr('آخر 3 أشهر') },
];

/** SPEC page 4: published reports at their approximate positions, with category / status / time filters. */
export function PublicMapPage() {
  // ?category=WASTE (from the home page's problem types) opens the map already filtered.
  const [category, setCategory] = useState(() => new URLSearchParams(window.location.search).get('category') ?? '');
  const [status, setStatus] = useState('');
  const [days, setDays] = useState('');

  const categories = useQuery({ queryKey: ['public', 'categories'], queryFn: () => get<{ categories: Category[] }>('/public/categories') });
  const qs = new URLSearchParams({
    ...(category ? { category } : {}), ...(status ? { status } : {}),
    ...(days ? { from: new Date(Date.now() - Number(days) * 86_400_000).toISOString() } : {}),
  }).toString();
  const reports = useQuery({ queryKey: ['public', 'reports', qs], queryFn: () => get<{ reports: PublicReport[] }>(`/public/reports?${qs}`) });
  const list = reports.data?.reports ?? [];

  const icons = useMemo(() => new Map<string, ReturnType<typeof pinIcon>>(), []);
  const iconFor = (color: string) => {
    if (!icons.has(color)) icons.set(color, pinIcon(color, 24));
    return icons.get(color)!;
  };

  return (
    <section className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
      <div className="mb-5 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold">{tr('خريطة البلاغات')}</h1>
          <p className="mt-1 text-ink-2">{tr('البلاغات الموثّقة فقط، بمواقع تقريبية لحماية الخصوصية.')}</p>
        </div>
        <p className="text-sm text-muted">{numberFormat.format(list.length)}{' '}{tr('بلاغ معروض')}</p>
      </div>

      <div className="mb-4 flex flex-wrap items-center gap-3 rounded-card border border-line bg-surface p-3">
        <Filter className="size-4 text-muted" />
        <Select label={tr('الفئة')} value={category} onChange={setCategory}
          options={[{ value: '', label: tr('كل الفئات') }, ...(categories.data?.categories ?? []).map((c) => ({ value: c.code, label: categoryName(c) }))]} />
        <Select label={tr('الحالة')} value={status} onChange={setStatus}
          options={[{ value: '', label: tr('كل المنشور') }, { value: 'VERIFIED', label: tr('موثّق') }, { value: 'IN_PROGRESS', label: tr('قيد المعالجة') }, { value: 'CLOSED', label: tr('مغلق') }]} />
        <Select label={tr('الفترة')} value={days} onChange={setDays} options={RANGES.map((r) => ({ value: r.key, label: r.label }))} />
      </div>

      {reports.isError && <div className="mb-4"><Alert tone="error">{errorText(reports.error)}</Alert></div>}

      <div className="grid gap-4 lg:grid-cols-[1fr_340px]">
        <BaseMap className="h-[65vh] min-h-[420px]">
          <MarkerClusterGroup chunkedLoading showCoverageOnHover={false} maxClusterRadius={50}>
            {list.map((r) => (
              <Marker key={r.reference} position={[r.latitude, r.longitude]} icon={iconFor(r.category?.color ?? '#64748b')}>
                <Popup>
                  <div dir="rtl" className="min-w-52 space-y-1.5 font-sans">
                    <CategoryChip category={r.category} />
                    <p className="!m-0 text-sm">{r.summary}</p>
                    <p className="!m-0 text-xs text-gray-500">{timeAgo(r.createdAt)} · {tr('{0} تأكيد', numberFormat.format(r.confirmationsCount))}</p>
                    <Link to={`/reports/${r.reference}`} className="text-sm font-semibold">{tr('التفاصيل')}</Link>
                  </div>
                </Popup>
              </Marker>
            ))}
          </MarkerClusterGroup>
        </BaseMap>

        <aside className="max-h-[65vh] space-y-3 overflow-y-auto">
          {list.length === 0 && !reports.isLoading && (
            <div className="flex gap-3 rounded-card border border-dashed border-line p-5 text-sm text-ink-2">
              <Info className="size-5 shrink-0 text-brand-600" />
              {tr('لا توجد بلاغات موثّقة بهذه المعايير بعد. تظهر البلاغات هنا بعد أن يراجعها مختص ويوثقها.')}
            </div>
          )}
          {list.slice(0, 50).map((r) => (
            <Link key={r.reference} to={`/reports/${r.reference}`} className="block rounded-card border border-line bg-surface p-4 hover:border-brand-300">
              <div className="flex items-center justify-between gap-2"><CategoryChip category={r.category} /><StatusBadge status={r.status} /></div>
              <p className="mt-2 line-clamp-2 text-sm text-ink-2">{r.summary}</p>
              <p className="mt-2 flex items-center gap-3 text-xs text-muted">
                <span>{timeAgo(r.createdAt)}</span>
                {r.area && <span>{r.area.name}</span>}
                <span className="inline-flex items-center gap-1"><Users className="size-3.5" /> {numberFormat.format(r.confirmationsCount)}</span>
              </p>
            </Link>
          ))}
        </aside>
      </div>
    </section>
  );
}

function Select({ label, value, onChange, options }: { label: string; value: string; onChange: (v: string) => void; options: { value: string; label: string }[] }) {
  return (
    <label className="flex items-center gap-2 text-sm">
      <span className="text-muted">{label}</span>
      <select value={value} onChange={(e) => onChange(e.target.value)}
        className={cx('h-9 rounded-lg border border-line bg-surface px-2 text-sm focus:border-brand-500 focus:outline-none')}>
        {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    </label>
  );
}
