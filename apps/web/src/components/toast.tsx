import { CheckCircle2, AlertCircle, X } from 'lucide-react';
import { useSyncExternalStore } from 'react';
import { tr } from '../i18n';
import { cx } from './ui';

/**
 * Short confirmations ("Saved", "Report verified") that appear at the top and fade after a few seconds.
 * Actions declare them on their mutation: `useMutation({ …, meta: { success: tr('…') } })`; main.tsx
 * shows them for every mutation, so no screen needs its own success banner.
 */
type Toast = { id: number; kind: 'success' | 'error'; text: string };

let toasts: Toast[] = [];
let nextId = 1;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

function dismiss(id: number) {
  toasts = toasts.filter((t) => t.id !== id);
  emit();
}

function show(kind: Toast['kind'], text: string) {
  const id = nextId++;
  toasts = [...toasts.slice(-2), { id, kind, text }]; // at most three at once
  emit();
  window.setTimeout(() => dismiss(id), kind === 'error' ? 7000 : 4000);
}

export const toast = {
  success: (text: string) => show('success', text),
  error: (text: string) => show('error', text),
};

export function Toaster() {
  const list = useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, () => toasts);
  return (
    <div className="pointer-events-none fixed inset-x-0 top-3 z-[2000] flex flex-col items-center gap-2 px-4 print:hidden" aria-live="polite" role="status">
      {list.map((t) => (
        <div key={t.id}
          className={cx('pointer-events-auto flex max-w-md items-center gap-2.5 rounded-xl px-4 py-3 text-sm font-medium shadow-lg ring-1 animate-[toast-in_.2s_ease-out]',
            t.kind === 'success' ? 'bg-ink text-canvas ring-black/10' : 'bg-red-700 text-white ring-red-900/30')}>
          {t.kind === 'success' ? <CheckCircle2 className="size-5 shrink-0 text-emerald-400" aria-hidden /> : <AlertCircle className="size-5 shrink-0" aria-hidden />}
          <span className="min-w-0">{t.text}</span>
          <button type="button" onClick={() => dismiss(t.id)} aria-label={tr('إغلاق')} className="-me-1 rounded-lg p-1 opacity-70 hover:opacity-100">
            <X className="size-4" />
          </button>
        </div>
      ))}
    </div>
  );
}
