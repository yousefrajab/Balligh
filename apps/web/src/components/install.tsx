import { Download, MonitorDown, MoreVertical, Share, Smartphone, SquarePlus, X } from 'lucide-react';
import { useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { tr } from '../i18n';
import { BrandMark } from './brand';
import { Button, Modal } from './ui';

/**
 * "Install بلّغ" as an app on the phone or computer.
 *  - Where the browser offers installing (Chrome, Edge, Android, on a secure address) → one tap.
 *  - Everywhere else (iPhone Safari, or a local test address the browser does not trust) → a short guide
 *    for this device. Hidden once the site already runs as an installed app.
 */
type InstallPrompt = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }> };

let deferred: InstallPrompt | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault(); // show our own button instead of the browser's mini bar
    deferred = e as InstallPrompt;
    emit();
  });
  window.addEventListener('appinstalled', () => { deferred = null; emit(); });
}

const useInstallable = () => useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, () => deferred !== null);

export const isInstalledApp = () =>
  typeof window !== 'undefined' && (matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true);

type Device = 'ios' | 'android' | 'desktop';
function device(): Device {
  const ua = navigator.userAgent;
  if (/iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return 'ios';
  return /Android/.test(ua) ? 'android' : 'desktop';
}

async function promptInstall() {
  const p = deferred;
  if (!p) return false;
  await p.prompt();
  await p.userChoice;
  deferred = null;
  emit();
  return true;
}

/** Header button. */
export function InstallAppButton({ label = true }: { label?: boolean }) {
  useInstallable();
  const [guide, setGuide] = useState(false);
  if (isInstalledApp()) return null;
  return (
    <>
      <button type="button" title={tr('ثبّت بلّغ كتطبيق على جهازك')} aria-label={tr('تثبيت التطبيق')}
        onClick={async () => { if (!(await promptInstall())) setGuide(true); }}
        className="flex h-10 items-center gap-1.5 rounded-xl px-2.5 text-sm font-medium text-brand-700 hover:bg-brand-50 dark:text-brand-300 dark:hover:bg-brand-900/30">
        <Download className="size-5" aria-hidden />{label && <span className="hidden sm:inline">{tr('ثبّت التطبيق')}</span>}
      </button>
      {guide && <InstallGuide onClose={() => setGuide(false)} />}
    </>
  );
}

/** A one-time bar at the bottom of phone screens: "install بلّغ". */
export function InstallBanner() {
  useInstallable();
  const [hidden, setHidden] = useState(() => { try { return localStorage.getItem('balligh:install-banner') === 'no'; } catch { return false; } });
  const [guide, setGuide] = useState(false);
  if (hidden || isInstalledApp() || typeof window === 'undefined' || device() === 'desktop') return null;
  const dismiss = () => { setHidden(true); try { localStorage.setItem('balligh:install-banner', 'no'); } catch { /* storage blocked */ } };
  return (
    <>
      <div className="fixed inset-x-3 bottom-3 z-50 flex items-center gap-3 rounded-2xl border border-line bg-surface p-3 shadow-xl md:hidden" role="region" aria-label={tr('تثبيت التطبيق')}>
        <BrandMark className="size-10 shrink-0" />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-bold">{tr('ثبّت بلّغ على جوالك')}</p>
          <p className="text-xs text-muted">{tr('يفتح كتطبيق، أسرع، ويعمل مع إنترنت ضعيف.')}</p>
        </div>
        <Button size="sm" onClick={async () => { if (!(await promptInstall())) setGuide(true); }}>{tr('تثبيت')}</Button>
        <button type="button" onClick={dismiss} aria-label={tr('إغلاق')} className="flex size-8 items-center justify-center rounded-lg text-muted hover:bg-surface-2"><X className="size-4" /></button>
      </div>
      {guide && <InstallGuide onClose={() => setGuide(false)} />}
    </>
  );
}

const isLocalTestAddress = () =>
  typeof window !== 'undefined' && (!window.isSecureContext || /^\d+\.\d+\.\d+\.\d+$/.test(location.hostname));

function InstallGuide({ onClose }: { onClose: () => void }) {
  const d = device();
  const steps: Record<Device, { Icon: typeof Share; text: string }[]> = {
    ios: [
      { Icon: Share, text: tr('افتح الموقع في Safari، ثم اضغط زر المشاركة أسفل الشاشة.') },
      { Icon: SquarePlus, text: tr('اختر «إضافة إلى الشاشة الرئيسية».') },
      { Icon: Smartphone, text: tr('اضغط «إضافة»: يظهر بلّغ بين تطبيقاتك.') },
    ],
    android: [
      { Icon: MoreVertical, text: tr('في Chrome اضغط ⋮ أعلى الشاشة.') },
      { Icon: Download, text: tr('اختر «تثبيت التطبيق» أو «إضافة إلى الشاشة الرئيسية».') },
      { Icon: Smartphone, text: tr('اضغط «تثبيت»: يظهر بلّغ بين تطبيقاتك.') },
    ],
    desktop: [
      { Icon: MonitorDown, text: tr('في Chrome أو Edge اضغط أيقونة التثبيت في نهاية شريط العنوان.') },
      { Icon: MoreVertical, text: tr('أو من القائمة ⋮ ← «التطبيقات» ← «تثبيت بلّغ».') },
      { Icon: Download, text: tr('يفتح بلّغ في نافذته الخاصة، ويُضاف إلى قائمة ابدأ وسطح المكتب.') },
    ],
  };
  // Rendered at the page level: the header's blurred backdrop would otherwise trap (and clip) the window.
  return createPortal(
    <Modal title={tr('ثبّت بلّغ كتطبيق')} onClose={onClose}>
      <ol className="space-y-3">
        {steps[d].map(({ Icon, text }, i) => (
          <li key={i} className="flex items-start gap-3">
            <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-brand-50 text-brand-700 dark:bg-brand-900/40 dark:text-brand-300"><Icon className="size-4" /></span>
            <span className="pt-1 text-sm leading-6">{text}</span>
          </li>
        ))}
      </ol>
      <p className="mt-4 rounded-lg bg-surface-2 p-3 text-xs leading-5 text-ink-2">
        {isLocalTestAddress()
          ? tr('أنت على عنوان تجربة محلي: بعض المتصفحات لا تعرض التثبيت عليه. بعد نشر الموقع على الإنترنت يعمل التثبيت بضغطة واحدة.')
          : tr('بعد التثبيت يفتح بلّغ بضغطة من شاشتك الرئيسية، دون شريط المتصفح، وتصلك منه الإشعارات.')}
      </p>
    </Modal>,
    document.body,
  );
}
