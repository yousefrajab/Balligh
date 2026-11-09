/** Step 3: precise location, and nearby reports to confirm instead of duplicating. */
import { useMutation, useQuery } from '@tanstack/react-query';
import { MapPin, Users } from 'lucide-react';
import { useNavigate } from 'react-router';
import { LocationPicker, type PickedLocation } from '../../../components/map';
import { CategoryChip, StatusBadge } from '../../../components/report';
import { Button } from '../../../components/ui';
import { get, post } from '../../../lib/api';
import type { NearbyReport } from '../../../lib/reports';
import { errorText, numberFormat, tr } from '../../../i18n';

// ───────── Step 3: location + nearby reports ─────────
export function LocationStep({ location, setLocation, guest }: { location: PickedLocation | null; setLocation: (v: PickedLocation) => void; guest?: boolean }) {
  const navigate = useNavigate();
  const nearby = useQuery({
    queryKey: ['reports', 'nearby', location?.latitude.toFixed(4), location?.longitude.toFixed(4)],
    queryFn: () => get<{ reports: NearbyReport[] }>(`/reports/nearby?lat=${location!.latitude}&lng=${location!.longitude}`),
    // Confirming a nearby report needs an account; visitors just send theirs (duplicates are caught in review).
    enabled: !!location && !guest,
  });
  const confirm = useMutation({
    meta: { success: tr('أُضيف تأكيدك إلى البلاغ.') },
    mutationFn: (id: number) => post(`/reports/${id}/confirm`),
    onSuccess: (_d, id) => navigate(`/app/reports/${id}?confirmed=1`),
  });
  const others = nearby.data?.reports.filter((r) => !r.mine) ?? [];

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-lg font-semibold">{tr('أين المشكلة؟')}</h2>
        <p className="mt-1 text-sm text-ink-2">{tr('الموقع الدقيق يراه المراجعون فقط. للعامة نعرض موقعاً تقريبياً (نحو 100 متر).')}</p>
      </div>
      <LocationPicker value={location} onChange={setLocation} />

      {others.length > 0 && (
        <div className="rounded-card border border-amber-300 bg-amber-50 p-4 dark:border-amber-800 dark:bg-amber-950/30">
          <h3 className="flex items-center gap-2 font-semibold text-amber-900 dark:text-amber-200">
            <Users className="size-5" />{' '}{tr('هل هي إحدى هذه المشكلات القريبة؟')}
          </h3>
          <p className="mt-1 text-sm text-amber-900/80 dark:text-amber-200/80">
            {tr('إن كانت كذلك، أكّدها بدل إرسال بلاغ جديد؛ هذا يرفع أولويتها ويمنع التكرار.')}
          </p>
          <ul className="mt-3 space-y-2">
            {others.map((r) => (
              <li key={r.id} className="flex items-center gap-3 rounded-xl bg-surface p-3">
                {r.thumbUrl ? <img src={r.thumbUrl} alt="" className="size-14 shrink-0 rounded-lg object-cover" /> : <MapPin className="size-6 text-muted" />}
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2"><CategoryChip category={r.category} /><StatusBadge status={r.status} /></div>
                  <p className="truncate text-sm text-ink-2">{r.summary}</p>
                  <p className="text-xs text-muted">{tr('على بعد')}{' '}{numberFormat.format(r.distanceMeters)}{' '}{tr('م ·')}{' '}{tr('{0} تأكيد', numberFormat.format(r.confirmationsCount))}</p>
                </div>
                <Button size="sm" variant="secondary" loading={confirm.isPending && confirm.variables === r.id} onClick={() => confirm.mutate(r.id)}>
                  {tr('نفس المشكلة')}
                </Button>
              </li>
            ))}
          </ul>
          {confirm.isError && <p className="mt-2 text-sm text-red-600">{errorText(confirm.error)}</p>}
        </div>
      )}
    </div>
  );
}
