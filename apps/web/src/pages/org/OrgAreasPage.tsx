import { AREA_TYPES, areaSchema, type AreaType } from '@balligh/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import L from 'leaflet';
import { MapPin, MousePointerClick, Pencil, Plus, Trash2, Undo2, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { GeoJSON, Marker, Polygon, Polyline, Tooltip, useMap, useMapEvents } from 'react-leaflet';
import { BaseMap } from '../../components/map';
import { Alert, Button, Card, cx, SelectField, Spinner, TextField } from '../../components/ui';
import { useFormErrors } from '../../hooks/useFormErrors';
import { del, get, patch, post } from '../../lib/api';
import { errorText, numberFormat, t, tr } from '../../i18n';
import { OrgTabs, useOrgId } from './OrgTabs';

type Ring = [number, number][]; // [lng, lat], closed
type Area = { id: number; name: string; type: AreaType; polygon: { type: 'Polygon'; coordinates: Ring[] }; reportsCount: number; organizationId: number | null };
type Other = { id: number; name: string; polygon: GeoJSON.Geometry; organization: { name: string } | null };
type LatLng = [number, number];

const TYPE_COLOR: Record<AreaType, string> = { NEIGHBORHOOD: '#225f44', CAMP: '#7c3aed', DISPLACEMENT_SITE: '#ea580c' };

/**
 * SPEC page 31: the organization's areas, drawn on the map. Reports inside an area go to this
 * organization's reviewers; camps and displacement sites weigh more in the priority.
 */
export function OrgAreasPage() {
  const orgId = useOrgId();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['org', orgId, 'areas'], queryFn: () => get<{ areas: Area[]; others: Other[] }>(`/org/${orgId}/areas`) });
  const [editing, setEditing] = useState<Area | 'new' | null>(null);
  const [focus, setFocus] = useState<Area | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const remove = useMutation({
    mutationFn: (id: number) => del<{ reportsReassigned: number }>(`/org/${orgId}/areas/${id}`),
    onSuccess: (r) => { setNotice(tr('حُذفت المنطقة.{0}', r.reportsReassigned ? tr(' أُعيد توزيع {0} بلاغ.', numberFormat.format(r.reportsReassigned)) : '')); qc.invalidateQueries({ queryKey: ['org', orgId] }); },
  });

  return (
    <>
      <OrgTabs />
      {notice && <div className="mb-4"><Alert tone="success">{notice}</Alert></div>}
      {remove.isError && <div className="mb-4"><Alert tone="error">{errorText(remove.error)}</Alert></div>}
      {q.isLoading && <Spinner />}
      {q.isError && <Alert tone="error">{errorText(q.error)}</Alert>}
      {q.data && (
        editing ? (
          <AreaEditor area={editing === 'new' ? null : editing} others={q.data.others} siblings={q.data.areas.filter((a) => editing === 'new' || a.id !== editing.id)}
            onClose={() => setEditing(null)}
            onSaved={(msg) => { setEditing(null); setNotice(msg); qc.invalidateQueries({ queryKey: ['org', orgId] }); }} />
        ) : (
          <div className="grid gap-6 lg:grid-cols-[1.6fr_1fr]">
            <BaseMap className="h-[60vh] min-h-[380px]">
              {q.data.others.map((o) => (
                <GeoJSON key={`o${o.id}`} data={o.polygon} style={{ color: '#94a3b8', weight: 1, dashArray: '4 4', fillOpacity: 0.03 }}>
                  <Tooltip sticky>{o.name}{o.organization ? ` · ${o.organization.name}` : tr(' · بلا منظمة')}</Tooltip>
                </GeoJSON>
              ))}
              {q.data.areas.map((a) => (
                <Polygon key={a.id} positions={toLatLngs(a.polygon.coordinates[0])} pathOptions={{ color: TYPE_COLOR[a.type], weight: focus?.id === a.id ? 4 : 2, fillOpacity: 0.12 }}
                  eventHandlers={{ click: () => setFocus(a) }}>
                  <Tooltip sticky>{a.name} · {t(`areaTypes.${a.type}`)}</Tooltip>
                </Polygon>
              ))}
              <FitTo rings={focus ? [focus.polygon.coordinates[0]] : q.data.areas.map((a) => a.polygon.coordinates[0])} />
            </BaseMap>

            <Card className="p-0">
              <div className="flex items-center justify-between border-b border-line p-4">
                <h2 className="font-semibold">{tr('مناطق المنظمة (')}{numberFormat.format(q.data.areas.length)})</h2>
                <Button size="sm" onClick={() => setEditing('new')}><Plus className="size-4" />{' '}{tr('منطقة جديدة')}</Button>
              </div>
              {q.data.areas.length === 0 && <p className="p-4 text-sm text-muted">{tr('لا مناطق بعد. ارسم أول منطقة لتبدأ البلاغات بالوصول إلى مراجعيكم.')}</p>}
              <ul className="divide-y divide-line">
                {q.data.areas.map((a) => (
                  <li key={a.id} className={cx('flex items-center gap-3 p-3', focus?.id === a.id && 'bg-surface-2')}>
                    <button type="button" className="flex min-w-0 flex-1 items-center gap-3 text-start" onClick={() => setFocus(a)}>
                      <span className="size-3 shrink-0 rounded-sm" style={{ background: TYPE_COLOR[a.type] }} aria-hidden />
                      <span className="min-w-0">
                        <span className="block truncate font-medium">{a.name}</span>
                        <span className="text-xs text-muted">{t(`areaTypes.${a.type}`)} · {tr('{0} بلاغ', numberFormat.format(a.reportsCount))}</span>
                      </span>
                    </button>
                    <button type="button" className="flex size-9 items-center justify-center rounded-lg text-ink-2 hover:bg-surface-2" aria-label={tr('تعديل {0}', a.name)} onClick={() => setEditing(a)}><Pencil className="size-4" /></button>
                    <button type="button" className="flex size-9 items-center justify-center rounded-lg text-ink-2 hover:bg-surface-2 hover:text-red-600" aria-label={tr('حذف {0}', a.name)}
                      onClick={() => confirm(tr('حذف «{0}»؟ البلاغات داخلها تنتقل إلى أي منطقة أخرى تحتويها، أو تبقى بلا منطقة.', a.name)) && remove.mutate(a.id)}>
                      <Trash2 className="size-4" />
                    </button>
                  </li>
                ))}
              </ul>
              <div className="flex flex-wrap gap-3 border-t border-line p-3 text-xs text-muted">
                {AREA_TYPES.map((ty) => <span key={ty} className="inline-flex items-center gap-1.5"><span className="size-2.5 rounded-sm" style={{ background: TYPE_COLOR[ty] }} /> {t(`areaTypes.${ty}`)}</span>)}
                <span className="inline-flex items-center gap-1.5"><span className="h-0 w-4 border-t border-dashed border-slate-400" />{' '}{tr('منظمات أخرى')}</span>
              </div>
            </Card>
          </div>
        )
      )}
    </>
  );
}

const toLatLngs = (ring: Ring): LatLng[] => ring.slice(0, -1).map(([lng, lat]) => [lat, lng]);

function FitTo({ rings }: { rings: Ring[] }) {
  const map = useMap();
  const key = JSON.stringify(rings.map((r) => r[0]));
  useEffect(() => {
    const pts = rings.flatMap((r) => r.map(([lng, lat]) => [lat, lng] as LatLng));
    if (pts.length) map.fitBounds(L.latLngBounds(pts), { padding: [30, 30], maxZoom: 16 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, key]);
  return null;
}

// ───────── Drawing / editing one area ─────────

const vertexIcon = L.divIcon({ className: '', iconSize: [14, 14], iconAnchor: [7, 7], html: '<span style="display:block;width:14px;height:14px;border-radius:50%;background:#fff;border:3px solid #225f44;box-shadow:0 1px 3px rgba(0,0,0,.4);cursor:grab"></span>' });

function ClickToAdd({ onAdd }: { onAdd: (p: LatLng) => void }) {
  useMapEvents({ click: (e) => onAdd([e.latlng.lat, e.latlng.lng]) });
  return null;
}

function AreaEditor({ area, others, siblings, onClose, onSaved }: {
  area: Area | null; others: Other[]; siblings: Area[]; onClose: () => void; onSaved: (message: string) => void;
}) {
  const orgId = useOrgId();
  const errors = useFormErrors();
  const [name, setName] = useState(area?.name ?? '');
  const [type, setType] = useState<AreaType>(area?.type ?? 'NEIGHBORHOOD');
  const [points, setPoints] = useState<LatLng[]>(area ? toLatLngs(area.polygon.coordinates[0]) : []);
  const initial = useMemo(() => (area ? [area.polygon.coordinates[0]] : siblings.map((s) => s.polygon.coordinates[0])), [area, siblings]);

  const polygon = { type: 'Polygon' as const, coordinates: points.length ? [[...points.map(([lat, lng]) => [lng, lat] as [number, number]), [points[0][1], points[0][0]] as [number, number]]] : [] };
  const save = useMutation({
    mutationFn: () => {
      const body = { name, type, polygon };
      return area
        ? patch<{ reportsReassigned: number }>(`/org/${orgId}/areas/${area.id}`, body)
        : post<{ reportsReassigned: number }>(`/org/${orgId}/areas`, body);
    },
    onSuccess: (r) => onSaved(`${area ? tr('حُفظت التعديلات') : tr('أُضيفت المنطقة')}.${r.reportsReassigned ? tr(' انتقل إليها {0} بلاغ موجود.', numberFormat.format(r.reportsReassigned)) : ''}`),
    onError: errors.fromApi,
  });
  const submit = () => { if (errors.validate(areaSchema, { name, type, polygon })) save.mutate(); };

  return (
    <div className="grid gap-6 lg:grid-cols-[1.6fr_1fr]">
      <div>
        <div className="mb-2 flex flex-wrap items-center gap-2 text-sm text-ink-2">
          <MousePointerClick className="size-4 text-brand-600" />{' '}{tr('انقر على الخريطة لإضافة زوايا المنطقة بالترتيب حول محيطها، واسحب أي نقطة لتعديلها.')}
        </div>
        <BaseMap className="h-[60vh] min-h-[380px]">
          {others.map((o) => <GeoJSON key={`o${o.id}`} data={o.polygon} style={{ color: '#94a3b8', weight: 1, dashArray: '4 4', fillOpacity: 0.03 }} />)}
          {siblings.map((s) => <Polygon key={s.id} positions={toLatLngs(s.polygon.coordinates[0])} pathOptions={{ color: TYPE_COLOR[s.type], weight: 1, fillOpacity: 0.05 }} />)}
          {points.length >= 3
            ? <Polygon positions={points} pathOptions={{ color: TYPE_COLOR[type], weight: 3, fillOpacity: 0.2 }} />
            : points.length === 2 && <Polyline positions={points} pathOptions={{ color: TYPE_COLOR[type], weight: 3 }} />}
          {points.map((p, i) => (
            <Marker key={i} position={p} icon={vertexIcon} draggable
              eventHandlers={{ dragend: (e) => { const ll = (e.target as L.Marker).getLatLng(); setPoints((ps) => ps.map((x, j) => (j === i ? [ll.lat, ll.lng] : x))); } }} />
          ))}
          <ClickToAdd onAdd={(p) => setPoints((ps) => [...ps, p])} />
          <FitTo rings={initial} />
        </BaseMap>
        <div className="mt-2 flex flex-wrap gap-2">
          <Button size="sm" variant="secondary" disabled={!points.length} onClick={() => setPoints((ps) => ps.slice(0, -1))}><Undo2 className="size-4" />{' '}{tr('تراجع عن آخر نقطة')}</Button>
          <Button size="sm" variant="ghost" disabled={!points.length} onClick={() => setPoints([])}><X className="size-4" />{' '}{tr('مسح الرسم')}</Button>
          <span className="ms-auto self-center text-sm text-muted"><MapPin className="inline size-4" /> {numberFormat.format(points.length)}{' '}{tr('نقطة')}</span>
        </div>
      </div>

      <Card>
        <h2 className="mb-4 text-lg font-semibold">{area ? tr('تعديل «{0}»', area.name) : tr('منطقة جديدة')}</h2>
        <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); submit(); }}>
          <TextField label={tr('اسم المنطقة')} value={name} onChange={(e) => setName(e.target.value)} error={errors.fields.name} placeholder={tr('مثال: مخيم المغازي')} />
          <SelectField label={tr('النوع')} value={type} onChange={(e) => setType(e.target.value as AreaType)}
            hint={tr('المخيمات ومواقع النزوح أعلى حساسية في حساب أولوية البلاغات.')}>
            {AREA_TYPES.map((ty) => <option key={ty} value={ty}>{t(`areaTypes.${ty}`)}</option>)}
          </SelectField>
          {errors.fields.polygon && <p className="text-sm text-red-600">{t(errors.fields.polygon)}</p>}
          {points.length > 0 && points.length < 3 && <p className="text-sm text-amber-700">{tr('أضف')}{' '}{numberFormat.format(3 - points.length)}{' '}{tr('نقطة على الأقل.')}</p>}
          {errors.general && <Alert tone="error">{errors.general}</Alert>}
          <div className="flex gap-2">
            <Button type="submit" loading={save.isPending} disabled={points.length < 3}>{t('common.save')}</Button>
            <Button type="button" variant="ghost" onClick={onClose}>{t('common.cancel')}</Button>
          </div>
        </form>
      </Card>
    </div>
  );
}
