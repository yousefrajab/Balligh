import { Download } from 'lucide-react';
import { useSyncExternalStore } from 'react';
import { tr } from '../i18n';

/** The browser's "install this app" offer (Chrome, Edge, Android), kept until the user uses it. */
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

/** Header button: "install بلّغ" as an app on the phone or computer. Hidden when not offered. */
export function InstallAppButton() {
  const installable = useInstallable();
  if (!installable) return null;
  return (
    <button type="button" title={tr('ثبّت بلّغ كتطبيق على جهازك')} aria-label={tr('تثبيت التطبيق')}
      onClick={async () => {
        const p = deferred;
        if (!p) return;
        await p.prompt();
        await p.userChoice;
        deferred = null;
        emit();
      }}
      className="flex h-10 items-center gap-1.5 rounded-xl px-3 text-sm font-medium text-brand-700 hover:bg-brand-50 dark:text-brand-300 dark:hover:bg-brand-900/30">
      <Download className="size-5" aria-hidden /> <span className="hidden sm:inline">{tr('ثبّت التطبيق')}</span>
    </button>
  );
}
