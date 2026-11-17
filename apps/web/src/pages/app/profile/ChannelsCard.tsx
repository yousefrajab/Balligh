/**
 * Where notifications reach you: email (Gmail…), this device, Telegram, SMS. Each channel shows whether
 * it is connected and how to connect it; one button sends a test on all of them and says what happened.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  BellRing, CheckCircle2, CircleSlash, ExternalLink, History, Mail, MessageSquareText, type LucideIcon, Send, Trash2, TriangleAlert,
} from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { PushDeviceControl } from '../../../components/push';
import { Alert, Button, Card, cx, TextField } from '../../../components/ui';
import { del, get, post } from '../../../lib/api';
import { dateTimeFormat, errorText, t, tr } from '../../../i18n';

type Channels = {
  email: { address: string; verified: boolean; live: boolean };
  push: { available: boolean; devices: number };
  telegram: { available: boolean; linked: boolean; linkedAt: string | null; bot: string | null };
  sms: { live: boolean; phone: string | null; verified: boolean };
};
type Outcome = { channel: 'inApp' | 'email' | 'push' | 'telegram' | 'sms'; status: 'SENT' | 'LOGGED' | 'FAILED' | 'OFF' | 'NOT_CONNECTED'; error?: string };
type Delivery = { id: number; type: string; channel: string; status: string; error: string | null; createdAt: string };

const KEY = ['channels'];

export function ChannelsCard() {
  const q = useQuery({ queryKey: KEY, queryFn: () => get<Channels>('/channels') });
  const c = q.data;
  return (
    <Card className="mt-6">
      <h2 className="text-lg font-semibold">{tr('قنوات الإشعارات')}</h2>
      <p className="mb-4 text-sm text-ink-2">{tr('اربط جوالك لتصلك أخبار بلاغاتك فور حدوثها: الخطورة، والتوثيق، و«تم حل مشكلتك»، ورسائل الفريق.')}</p>
      <PushDeviceControl />
      {q.isError && <Alert tone="error">{errorText(q.error)}</Alert>}
      {c && (
        <div className="grid gap-4 md:grid-cols-3">
          <EmailTile c={c.email} />
          <TelegramTile c={c.telegram} />
          <SmsTile c={c.sms} />
        </div>
      )}
      <TestAndLog />
    </Card>
  );
}

function Tile({ Icon, title, state, children }: { Icon: LucideIcon; title: string; state: 'on' | 'trial' | 'off'; children: ReactNode }) {
  const chip = {
    on: ['bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-200', tr('متصل')],
    trial: ['bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-200', tr('وضع التجربة')],
    off: ['bg-surface-2 text-muted', tr('غير متصل')],
  }[state];
  return (
    <section className={cx('flex flex-col rounded-xl border p-4', state === 'on' ? 'border-emerald-300 dark:border-emerald-900' : 'border-line')}>
      <div className="mb-2 flex items-center gap-2">
        <Icon className="size-5 text-brand-700 dark:text-brand-300" aria-hidden />
        <h3 className="flex-1 font-semibold">{title}</h3>
        <span className={cx('rounded-full px-2 py-0.5 text-[11px] font-semibold', chip[0])}>{chip[1]}</span>
      </div>
      <div className="flex flex-1 flex-col gap-3 text-sm text-ink-2">{children}</div>
    </section>
  );
}

function EmailTile({ c }: { c: Channels['email'] }) {
  return (
    <Tile Icon={Mail} title={tr('البريد الإلكتروني')} state={c.live ? 'on' : 'trial'}>
      <p dir="ltr" className="truncate text-start font-medium text-ink">{c.address}</p>
      <p>{c.live
        ? tr('تصلك رسالة منسقة لكل خبر مهم، مع زر يفتح البلاغ مباشرة.')
        : tr('البريد لم يُربط بخادم إرسال بعد: الرسائل تُكتب في سجل الخادم فقط. يكفي ضبط Gmail في إعدادات الخادم.')}</p>
    </Tile>
  );
}

function TelegramTile({ c }: { c: Channels['telegram'] }) {
  const qc = useQueryClient();
  const [waiting, setWaiting] = useState(false);
  // While the user is in Telegram, check every few seconds whether the link went through.
  useQuery({
    queryKey: [...KEY, 'wait'], enabled: waiting && !c.linked, refetchInterval: 3000,
    queryFn: async () => { const fresh = await get<Channels>('/channels'); qc.setQueryData(KEY, fresh); if (fresh.telegram.linked) setWaiting(false); return fresh; },
  });
  const link = useMutation({
    mutationFn: () => post<{ url: string }>('/channels/telegram/link'),
    onSuccess: ({ url }) => { setWaiting(true); window.open(url, '_blank', 'noopener'); },
  });
  const unlink = useMutation({ mutationFn: () => del('/channels/telegram'), onSuccess: () => qc.invalidateQueries({ queryKey: KEY }), meta: { success: tr('فُصل تيليجرام.') } });

  return (
    <Tile Icon={Send} title="Telegram" state={c.linked ? 'on' : 'off'}>
      {!c.available && <p>{tr('بوت تيليجرام لم يُضبط على الخادم بعد. حين يُضبط تستطيع ربطه بضغطة.')}</p>}
      {c.available && c.linked && (
        <>
          <p>{tr('مرتبط. تصلك الأخبار من بوت بلّغ فوراً، وتستطيع كتابة /reports لرؤية بلاغاتك.')}</p>
          {c.linkedAt && <p className="text-xs text-muted">{tr('منذ')}{' '}{dateTimeFormat.format(new Date(c.linkedAt))}</p>}
          <Button size="sm" variant="ghost" className="self-start" onClick={() => unlink.mutate()} loading={unlink.isPending}><CircleSlash className="size-4" />{' '}{tr('فصل')}</Button>
        </>
      )}
      {c.available && !c.linked && (
        <>
          <p>{tr('مجاني وسريع: رسالة على جوالك مع زر يفتح البلاغ. لا نحتاج رقم هاتفك.')}</p>
          <Button size="sm" className="self-start" onClick={() => link.mutate()} loading={link.isPending}><Send className="size-4" />{' '}{tr('ربط تيليجرام')}</Button>
          {waiting && (
            <p className="rounded-lg bg-surface-2 p-2 text-xs" role="status">
              {tr('في تيليجرام اضغط «Start» (أو «ابدأ»)، ثم ارجع هنا. ننتظر الربط…')}
              {link.data && <a href={link.data.url} target="_blank" rel="noopener noreferrer" className="ms-1 inline-flex items-center gap-1 font-semibold text-brand-700 dark:text-brand-300">{tr('افتح البوت')}<ExternalLink className="size-3" /></a>}
            </p>
          )}
          {link.isError && <p className="text-red-600" role="alert">{errorText(link.error)}</p>}
        </>
      )}
    </Tile>
  );
}

function SmsTile({ c }: { c: Channels['sms'] }) {
  const qc = useQueryClient();
  const [phone, setPhone] = useState(c.phone ?? '');
  const [code, setCode] = useState('');
  const [editing, setEditing] = useState(!c.verified);
  const send = useMutation({ mutationFn: () => post<{ devCode?: string; expiresInMinutes: number }>('/channels/phone/send-code', { phone }) });
  const verify = useMutation({
    mutationFn: () => post('/channels/phone/verify', { code }),
    onSuccess: () => { setEditing(false); setCode(''); send.reset(); qc.invalidateQueries({ queryKey: KEY }); },
    meta: { success: tr('تم التحقق من رقمك.') },
  });
  const remove = useMutation({ mutationFn: () => del('/channels/phone'), onSuccess: () => { setPhone(''); setEditing(true); qc.invalidateQueries({ queryKey: KEY }); } });
  const sendError = send.error ? errorText(send.error) : undefined;

  return (
    <Tile Icon={MessageSquareText} title={tr('رسائل SMS')} state={c.verified ? (c.live ? 'on' : 'trial') : 'off'}>
      <p>{tr('للأخبار المهمة فقط: التوثيق، وبدء العمل، و«تم حل مشكلتك»، والتنبيهات العاجلة.')}</p>
      {!c.live && <p className="text-xs text-amber-700 dark:text-amber-300">{tr('خدمة الرسائل لم تُفعّل على الخادم بعد: الرسائل تُسجَّل فقط، والرمز يظهر هنا للتجربة.')}</p>}
      {c.verified && !editing ? (
        <>
          <p className="flex items-center gap-1.5 font-medium text-ink"><CheckCircle2 className="size-4 text-emerald-600" /><span dir="ltr">{c.phone}</span></p>
          <div className="flex gap-2">
            <Button size="sm" variant="ghost" onClick={() => setEditing(true)}>{tr('تغيير الرقم')}</Button>
            <Button size="sm" variant="ghost" onClick={() => remove.mutate()} loading={remove.isPending} aria-label={tr('حذف الرقم')}><Trash2 className="size-4" /></Button>
          </div>
        </>
      ) : !send.isSuccess ? (
        <form className="space-y-2" onSubmit={(e) => { e.preventDefault(); send.mutate(); }}>
          <TextField label={tr('رقم الجوال')} dir="ltr" inputMode="tel" autoComplete="tel" placeholder="059 123 4567" value={phone} onChange={(e) => { setPhone(e.target.value); send.reset(); }} error={sendError} />
          <Button size="sm" type="submit" loading={send.isPending} disabled={!phone.trim()}>{tr('أرسل رمز التحقق')}</Button>
        </form>
      ) : (
        <form className="space-y-2" onSubmit={(e) => { e.preventDefault(); verify.mutate(); }}>
          <p>{tr('أرسلنا رمزاً من 6 أرقام إلى')}{' '}<b dir="ltr">{phone}</b>.</p>
          {send.data?.devCode && <p className="rounded-lg bg-amber-50 p-2 text-xs text-amber-800 dark:bg-amber-950/30 dark:text-amber-200">{tr('وضع التجربة: الرمز هو')}{' '}<b dir="ltr" className="font-mono text-sm">{send.data.devCode}</b></p>}
          <TextField label={tr('رمز التحقق')} dir="ltr" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
            error={verify.error ? errorText(verify.error) : undefined} />
          <div className="flex gap-2">
            <Button size="sm" type="submit" loading={verify.isPending} disabled={code.length !== 6}>{tr('تحقق')}</Button>
            <Button size="sm" type="button" variant="ghost" onClick={() => send.reset()}>{tr('رقم آخر')}</Button>
          </div>
        </form>
      )}
    </Tile>
  );
}

const CHANNEL_LABEL = (): Record<string, string> => ({
  inApp: t('profile.inApp'), email: t('profile.byEmail'), push: t('profile.onDevice'), telegram: t('profile.byTelegram'), sms: t('profile.bySms'),
});
const STATUS_LABEL = (): Record<Outcome['status'], [string, string]> => ({
  SENT: [tr('وصل'), 'text-emerald-700 dark:text-emerald-300'],
  LOGGED: [tr('سُجّل (وضع التجربة)'), 'text-amber-700 dark:text-amber-300'],
  FAILED: [tr('فشل'), 'text-red-600'],
  OFF: [tr('متوقف'), 'text-muted'],
  NOT_CONNECTED: [tr('غير مربوط'), 'text-muted'],
});

const TYPE_LABEL = (): Record<string, string> => ({
  test: tr('رسالة تجريبية'), 'phone.verify': tr('رمز التحقق'), 'report.received': tr('وصول البلاغ'), 'report.analysisDone': tr('التصنيف والخطورة'),
  'report.statusChanged': tr('تغيّر الحالة'), 'report.categoryChanged': tr('تصحيح التصنيف'), 'report.confirmed': tr('تأكيد من الجيران'),
  'report.markedDuplicate': tr('ربط بمكرر'), 'chat.message': tr('رسالة من الفريق'), 'report.urgentInArea': tr('بلاغ عاجل'), 'report.reopened': tr('إعادة فتح'), 'org.added': tr('إضافة إلى جهة'), 'health.alert': tr('إنذار صحي مبكر'),
});

/** One test message on every channel, then a line per channel saying what happened; and the recent log. */
function TestAndLog() {
  const [showLog, setShowLog] = useState(false);
  const test = useMutation({ mutationFn: () => post<{ outcomes: Outcome[] }>('/channels/test') });
  const log = useQuery({ queryKey: [...KEY, 'log', test.submittedAt], queryFn: () => get<{ deliveries: Delivery[] }>('/channels/deliveries'), enabled: showLog });
  const labels = CHANNEL_LABEL();
  const statuses = STATUS_LABEL();
  return (
    <div className="mt-5 border-t border-line pt-4">
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="secondary" onClick={() => test.mutate()} loading={test.isPending}><BellRing className="size-4" />{' '}{tr('أرسل لي رسالة تجريبية على كل القنوات')}</Button>
        <Button variant="ghost" onClick={() => setShowLog((v) => !v)} aria-expanded={showLog}><History className="size-4" />{' '}{tr('آخر ما أُرسل إليّ')}</Button>
      </div>
      {test.isError && <p className="mt-2 text-sm text-red-600" role="alert">{errorText(test.error)}</p>}
      {test.data && (
        <ul className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-4" role="status">
          {test.data.outcomes.filter((o) => o.channel !== 'inApp').map((o) => (
            <li key={o.channel} className="flex items-center justify-between gap-2 rounded-lg bg-surface-2 px-3 py-2 text-sm">
              <span className="font-medium">{labels[o.channel]}</span>
              <span className={cx('inline-flex items-center gap-1 text-xs font-semibold', statuses[o.status][1])} title={o.error}>
                {o.status === 'FAILED' && <TriangleAlert className="size-3.5" />}{statuses[o.status][0]}
              </span>
            </li>
          ))}
        </ul>
      )}
      {showLog && (
        <div className="mt-3 max-h-64 overflow-auto rounded-lg border border-line">
          {log.data?.deliveries.length === 0 && <p className="p-3 text-sm text-muted">{tr('لم يُرسل إليك شيء بعد.')}</p>}
          <table className="w-full text-sm">
            <tbody className="divide-y divide-line">
              {log.data?.deliveries.map((d) => (
                <tr key={d.id}>
                  <td className="px-3 py-1.5 text-xs text-muted">{dateTimeFormat.format(new Date(d.createdAt))}</td>
                  <td className="px-3 py-1.5">{labels[d.channel] ?? d.channel}</td>
                  <td className="px-3 py-1.5 text-xs text-ink-2">{TYPE_LABEL()[d.type] ?? d.type}</td>
                  <td className={cx('px-3 py-1.5 text-xs font-semibold', statuses[d.status as Outcome['status']]?.[1])} title={d.error ?? undefined}>{statuses[d.status as Outcome['status']]?.[0] ?? d.status}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

