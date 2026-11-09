import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BellOff, BellRing, Send, Smartphone, X } from 'lucide-react';
import { useState } from 'react';
import { disablePush, enablePush, needsInstallFirst, pushState, sendTestPush, type PushState } from '../lib/push';
import { errorText, numberFormat, tr } from '../i18n';
import { Button, cx } from './ui';

const KEY = ['push', 'state'];
const usePushState = () => useQuery({ queryKey: KEY, queryFn: pushState, staleTime: 60_000, retry: false });

const BLOCKED_HELP = tr('منعتَ الإشعارات لهذا الموقع. لتفعيلها: اضغط رمز القفل بجانب العنوان في المتصفح ← الإشعارات ← سماح، ثم أعد تحميل الصفحة.');
const IOS_HELP = tr('على آيفون: افتح الموقع في Safari ← زر المشاركة ← «إضافة إلى الشاشة الرئيسية»، ثم افتح بلّغ من أيقونته وفعّل الإشعارات من هنا.');

/** Profile: notifications on this device (on/off, test), with the right help when it is not possible. */
export function PushDeviceControl() {
  const qc = useQueryClient();
  const state = usePushState();
  const set = (s: PushState) => qc.setQueryData(KEY, s);
  const enable = useMutation({ mutationFn: enablePush, onSuccess: set });
  const disable = useMutation({ mutationFn: disablePush, onSuccess: set });
  const test = useMutation({ mutationFn: sendTestPush });
  const s = state.data;

  return (
    <div className={cx('mb-4 rounded-xl border p-4', s === 'on' ? 'border-emerald-300 bg-emerald-50/60 dark:border-emerald-900 dark:bg-emerald-950/20' : 'border-line bg-surface-2')}>
      <div className="flex flex-wrap items-center gap-3">
        <Smartphone className="size-6 shrink-0 text-brand-700 dark:text-brand-300" aria-hidden />
        <div className="min-w-56 flex-1">
          <p className="font-semibold">{tr('إشعارات على هذا الجهاز')}</p>
          <p className="text-sm text-ink-2">
            {s === 'on' && tr('مفعّلة: تصلك الإشعارات على هذا الجهاز حتى والموقع مغلق.')}
            {s === 'off' && (needsInstallFirst() ? IOS_HELP : tr('تصلك أخبار بلاغاتك ورسائل الجهة فوراً، حتى والموقع مغلق.'))}
            {s === 'denied' && BLOCKED_HELP}
            {s === 'unsupported' && (needsInstallFirst() ? IOS_HELP : tr('هذا المتصفح لا يدعم الإشعارات. جرّب Chrome أو Edge أو Firefox.'))}
            {s === 'unavailable' && tr('الإشعارات على الأجهزة غير مفعّلة على الخادم بعد.')}
            {state.isLoading && tr('جارٍ التحقق…')}
          </p>
        </div>
        {s === 'off' && !needsInstallFirst() && (
          <Button onClick={() => enable.mutate()} loading={enable.isPending}><BellRing className="size-4" />{' '}{tr('فعّل الإشعارات')}</Button>
        )}
        {s === 'on' && (
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="secondary" onClick={() => test.mutate()} loading={test.isPending}><Send className="size-4" />{' '}{tr('أرسل إشعاراً تجريبياً')}</Button>
            <Button size="sm" variant="ghost" onClick={() => disable.mutate()} loading={disable.isPending}><BellOff className="size-4" />{' '}{tr('إيقاف على هذا الجهاز')}</Button>
          </div>
        )}
      </div>
      {test.isSuccess && (
        <p className="mt-2 text-sm text-emerald-700 dark:text-emerald-300" role="status">
          {tr('أُرسل إلى')}{' '}{numberFormat.format(test.data.sent)}{' '}{tr('جهاز. يظهر خلال ثوانٍ.')}
        </p>
      )}
      {(enable.isError || disable.isError || test.isError) && (
        <p className="mt-2 text-sm text-red-600" role="alert">{errorText(enable.error ?? disable.error ?? test.error)}</p>
      )}
    </div>
  );
}

/**
 * A one-line invitation at the moment it matters (right after sending a report): "know as soon as the
 * status changes". Hidden when not possible, already on, or dismissed on this device.
 */
export function EnablePushPrompt() {
  const qc = useQueryClient();
  const state = usePushState();
  const [hidden, setHidden] = useState(() => { try { return localStorage.getItem('balligh:push-prompt') === 'no'; } catch { return false; } });
  const enable = useMutation({ mutationFn: enablePush, onSuccess: (s) => qc.setQueryData(KEY, s) });
  if (hidden || state.data !== 'off' || needsInstallFirst()) return null;
  return (
    <div className="mb-4 flex flex-wrap items-center gap-3 rounded-xl border border-brand-200 bg-brand-50/70 p-3 dark:border-brand-900 dark:bg-brand-900/20">
      <BellRing className="size-5 text-brand-700 dark:text-brand-300" aria-hidden />
      <p className="min-w-52 flex-1 text-sm">{tr('اعرف فور تغيّر حالة بلاغك أو وصول رد من الجهة، حتى والموقع مغلق.')}</p>
      <Button size="sm" onClick={() => enable.mutate()} loading={enable.isPending}>{tr('فعّل الإشعارات')}</Button>
      <button type="button" aria-label={tr('إخفاء')} className="rounded-lg p-1.5 text-muted hover:bg-surface-2"
        onClick={() => { setHidden(true); try { localStorage.setItem('balligh:push-prompt', 'no'); } catch { /* ignore */ } }}>
        <X className="size-4" />
      </button>
    </div>
  );
}
