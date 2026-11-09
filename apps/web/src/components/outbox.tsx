import { useQueryClient } from '@tanstack/react-query';
import { CloudOff, CloudUpload, Trash2, WifiOff } from 'lucide-react';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { useSession } from '../auth/session';
import { imageBlob, removeQueued, sendQueued, useOutbox, useOutboxSending, type QueuedReport } from '../lib/outbox';
import { timeAgo } from '../lib/reports';
import { numberFormat, t, tr } from '../i18n';
import { Button, Card } from './ui';

const onlineSubscribe = (l: () => void) => {
  window.addEventListener('online', l);
  window.addEventListener('offline', l);
  return () => { window.removeEventListener('online', l); window.removeEventListener('offline', l); };
};
export const useOnline = () => useSyncExternalStore(onlineSubscribe, () => navigator.onLine);

/**
 * Top-of-page strip in the signed-in app: says when the device is offline, and sends reports saved
 * offline as soon as the connection is back (also on every app start).
 */
export function OutboxBanner() {
  const { user } = useSession();
  const online = useOnline();
  const queued = useOutbox(user?.id);
  const waiting = queued.filter((r) => !r.error).length;
  const qc = useQueryClient();
  const sending = useOutboxSending();
  const [sentNow, setSentNow] = useState(0);
  const userId = user?.id;

  // Back online (or app started) with reports waiting: send them.
  useEffect(() => {
    if (!online || !waiting || !userId) return;
    void sendQueued(userId).then((n) => {
      if (!n) return;
      setSentNow(n);
      void qc.invalidateQueries({ queryKey: ['reports'] });
    });
  }, [online, waiting, userId, qc]);
  useEffect(() => {
    if (!sentNow) return;
    const id = setTimeout(() => setSentNow(0), 6000);
    return () => clearTimeout(id);
  }, [sentNow]);

  if (!online) {
    return (
      <Strip tone="offline" Icon={WifiOff}>
        {tr('أنت غير متصل بالإنترنت. يمكنك كتابة بلاغ الآن؛ يُحفظ على جهازك ويُرسل تلقائياً عند عودة الاتصال.')}
        {waiting > 0 && <strong className="ms-1">({numberFormat.format(waiting)}{' '}{tr('بانتظار الإرسال)')}</strong>}
      </Strip>
    );
  }
  if (sending && waiting > 0) return <Strip tone="info" Icon={CloudUpload}>{tr('جارٍ إرسال')}{' '}{numberFormat.format(waiting)}{' '}{tr('بلاغ محفوظ على جهازك…')}</Strip>;
  if (sentNow) return <Strip tone="success" Icon={CloudUpload}>{tr('عاد الاتصال وأُرسل')}{' '}{numberFormat.format(sentNow)}{' '}{tr('بلاغ كان محفوظاً على جهازك.')}</Strip>;
  return null;
}

function Strip({ tone, Icon, children }: { tone: 'offline' | 'info' | 'success'; Icon: typeof WifiOff; children: React.ReactNode }) {
  const cls = {
    offline: 'bg-ink text-canvas',
    info: 'bg-brand-700 text-white',
    success: 'bg-emerald-700 text-white',
  }[tone];
  return (
    <div role="status" className={`flex items-center justify-center gap-2 px-4 py-2 text-center text-sm ${cls}`}>
      <Icon className="size-4 shrink-0" aria-hidden /> <span>{children}</span>
    </div>
  );
}

/** "Waiting to be sent" list for My reports: what is still on this device. */
export function QueuedReports() {
  const { user } = useSession();
  const queued = useOutbox(user?.id);
  const online = useOnline();
  if (!queued.length) return null;
  return (
    <Card className="mb-6 border-amber-300 bg-amber-50/60 dark:border-amber-800/60 dark:bg-amber-950/20">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <CloudOff className="size-5 text-amber-700 dark:text-amber-300" aria-hidden />
        <h2 className="font-semibold">{tr('على جهازك، بانتظار الإرسال (')}{numberFormat.format(queued.length)})</h2>
        {online && user && queued.some((r) => !r.error) && (
          <Button size="sm" variant="secondary" className="ms-auto" onClick={() => void sendQueued(user.id)}><CloudUpload className="size-4" />{' '}{tr('أرسل الآن')}</Button>
        )}
      </div>
      <ul className="divide-y divide-line">
        {queued.map((r) => <QueuedRow key={r.id} r={r} />)}
      </ul>
    </Card>
  );
}

function QueuedRow({ r }: { r: QueuedReport }) {
  const [thumb] = useState(() => (r.images[0] ? URL.createObjectURL(imageBlob(r.images[0])) : null));
  useEffect(() => () => { if (thumb) URL.revokeObjectURL(thumb); }, [thumb]);
  return (
    <li className="flex items-center gap-3 py-3">
      {thumb ? <img src={thumb} alt="" className="size-12 shrink-0 rounded-xl object-cover" /> : <span className="size-12 shrink-0 rounded-xl bg-surface-2" />}
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium">{r.fields.description}</p>
        <p className="text-xs text-muted">
          {tr('حُفظ')}{' '}{timeAgo(r.createdAt)}
          {r.error && <span className="ms-2 text-red-600">{tr('رفضه الخادم:')}{' '}{t(r.error)}</span>}
        </p>
      </div>
      <button type="button" aria-label={tr('حذف البلاغ المحفوظ')} title={tr('حذف')} onClick={() => { if (confirm(tr('حذف هذا البلاغ المحفوظ من جهازك؟ لن يُرسل.'))) void removeQueued(r.id); }}
        className="flex size-9 items-center justify-center rounded-lg text-ink-2 hover:bg-surface-2 hover:text-red-600">
        <Trash2 className="size-[18px]" />
      </button>
    </li>
  );
}
