/** Shared building blocks. Styling uses the design tokens from index.css (surface, line, ink, muted, brand). */
import { AlertCircle, AlertTriangle, CheckCircle2, Eye, EyeOff, Info, Loader2, Moon, Sun, X, type LucideIcon, Languages } from 'lucide-react';
import {
  forwardRef, useEffect, useId, useState,
  type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes,
} from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router';
import { BrandMark } from './brand';
import { numberFormat, t, lang, setLang } from '../i18n';

export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');

// ───────── Button ─────────
type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
  size?: 'sm' | 'md' | 'lg';
  loading?: boolean;
  block?: boolean;
};

const buttonBase =
  'inline-flex items-center justify-center gap-2 rounded-xl font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-60';
const buttonVariants = {
  primary: 'bg-brand-600 text-white hover:bg-brand-700 dark:bg-brand-600 dark:hover:bg-brand-500',
  secondary: 'border border-line bg-surface text-ink hover:bg-surface-2',
  ghost: 'text-ink-2 hover:bg-surface-2 hover:text-ink',
  danger: 'bg-red-600 text-white hover:bg-red-700',
};
const buttonSizes = { sm: 'h-9 px-3 text-sm', md: 'h-11 px-5', lg: 'h-12 px-6 text-lg' };

export const buttonClass = (variant: keyof typeof buttonVariants = 'primary', size: keyof typeof buttonSizes = 'md', block = false) =>
  cx(buttonBase, buttonVariants[variant], buttonSizes[size], block && 'w-full');

export function Button({ variant = 'primary', size = 'md', loading, block, className, children, disabled, ...rest }: ButtonProps) {
  return (
    <button className={cx(buttonClass(variant, size, block), className)} disabled={disabled || loading} {...rest}>
      {loading && <Loader2 className="size-4 animate-spin" aria-hidden />}
      {children}
    </button>
  );
}

// ───────── Form fields ─────────
const inputClass =
  'h-11 w-full rounded-xl border border-line bg-surface px-3.5 text-ink placeholder:text-muted transition focus:border-brand-500 focus:outline-none focus:ring-3 focus:ring-brand-500/20 aria-[invalid=true]:border-red-500';

type FieldProps = { label: string; error?: string; hint?: string; optional?: boolean };

function FieldShell({ id, label, error, hint, optional, children }: FieldProps & { id: string; children: ReactNode }) {
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="block text-sm font-medium text-ink-2">
        {label} {optional && <span className="text-muted">({t('common.optional')})</span>}
      </label>
      {children}
      {error ? (
        <p id={`${id}-error`} className="text-sm text-red-600 dark:text-red-400">{t(error)}</p>
      ) : hint ? (
        <p id={`${id}-hint`} className="text-sm text-muted">{hint}</p>
      ) : null}
    </div>
  );
}

export const TextField = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement> & FieldProps>(
  function TextField({ label, error, hint, optional, id, className, ...rest }, ref) {
    const autoId = useId();
    const fieldId = id ?? autoId;
    return (
      <FieldShell id={fieldId} label={label} error={error} hint={hint} optional={optional}>
        <input ref={ref} id={fieldId} aria-invalid={!!error} aria-describedby={error ? `${fieldId}-error` : hint ? `${fieldId}-hint` : undefined}
          className={cx(inputClass, className)} {...rest} />
      </FieldShell>
    );
  },
);

export function PasswordField(props: InputHTMLAttributes<HTMLInputElement> & FieldProps) {
  const [show, setShow] = useState(false);
  const { label, error, hint, optional, id, ...rest } = props;
  const autoId = useId();
  const fieldId = id ?? autoId;
  return (
    <FieldShell id={fieldId} label={label} error={error} hint={hint} optional={optional}>
      <div className="relative">
        <input id={fieldId} type={show ? 'text' : 'password'} aria-invalid={!!error} className={cx(inputClass, 'pe-11')} {...rest} />
        <button type="button" onClick={() => setShow((s) => !s)} aria-label={t(show ? 'common.hidePassword' : 'common.showPassword')}
          className="absolute inset-y-0 end-0 flex w-11 items-center justify-center text-muted hover:text-ink">
          {show ? <EyeOff className="size-5" /> : <Eye className="size-5" />}
        </button>
      </div>
    </FieldShell>
  );
}

export function TextArea({ label, error, hint, optional, id, className, ...rest }: TextareaHTMLAttributes<HTMLTextAreaElement> & FieldProps) {
  const autoId = useId();
  const fieldId = id ?? autoId;
  return (
    <FieldShell id={fieldId} label={label} error={error} hint={hint} optional={optional}>
      <textarea id={fieldId} aria-invalid={!!error} className={cx(inputClass, 'h-auto min-h-32 py-3', className)} {...rest} />
    </FieldShell>
  );
}

export function Checkbox({ label, ...rest }: InputHTMLAttributes<HTMLInputElement> & { label: ReactNode }) {
  return (
    <label className="inline-flex cursor-pointer items-center gap-2 text-sm text-ink-2">
      <input type="checkbox" className="size-4 rounded accent-brand-600" {...rest} />
      {label}
    </label>
  );
}

// ───────── Feedback ─────────
const alertTones = {
  error: { cls: 'border-red-200 bg-red-50 text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200', Icon: AlertCircle },
  success: { cls: 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200', Icon: CheckCircle2 },
  info: { cls: 'border-sky-200 bg-sky-50 text-sky-800 dark:border-sky-900 dark:bg-sky-950/40 dark:text-sky-200', Icon: Info },
  warning: { cls: 'border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-100', Icon: AlertTriangle },
};

export function Alert({ tone = 'info', children }: { tone?: keyof typeof alertTones; children: ReactNode }) {
  const { cls, Icon } = alertTones[tone];
  return (
    <div role={tone === 'error' ? 'alert' : 'status'} className={cx('flex items-start gap-3 rounded-xl border p-3.5 text-sm', cls)}>
      <Icon className="mt-0.5 size-5 shrink-0" aria-hidden />
      <div className="min-w-0">{children}</div>
    </div>
  );
}

export function Spinner({ label = t('common.loading') }: { label?: string }) {
  return (
    <span role="status" className="inline-flex items-center gap-2 text-muted">
      <Loader2 className="size-5 animate-spin" aria-hidden /> {label}
    </span>
  );
}

// ───────── Layout pieces ─────────
export function Card({ className, children }: { className?: string; children: ReactNode }) {
  return <section className={cx('rounded-card border border-line bg-surface p-6 shadow-card', className)}>{children}</section>;
}

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: string; actions?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="text-2xl font-bold sm:text-3xl">{title}</h1>
        {subtitle && <p className="mt-1.5 text-ink-2">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

/** `narrow`: on small phones only the mark is shown, leaving room in the header (e.g. for "back"). */
export function Logo({ to = '/', compact = false, narrow = false }: { to?: string; compact?: boolean; narrow?: boolean }) {
  return (
    <Link to={to} className="inline-flex items-center gap-2.5 font-bold text-ink" aria-label={t('app.name')}>
      <BrandMark className="size-9" />
      {!compact && <span className={cx('text-xl', narrow && 'max-[420px]:hidden')}>{t('app.name')}</span>}
    </Link>
  );
}

export function ThemeToggle() {
  const [dark, setDark] = useState(() => document.documentElement.classList.contains('dark'));
  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark);
    try { localStorage.setItem('balligh-theme', dark ? 'dark' : 'light'); } catch { /* private mode */ }
  }, [dark]);
  return (
    <button type="button" onClick={() => setDark((d) => !d)} aria-label={t('nav.theme')} title={t('nav.theme')}
      className="flex size-10 items-center justify-center rounded-xl text-ink-2 hover:bg-surface-2 hover:text-ink">
      {dark ? <Sun className="size-5" /> : <Moon className="size-5" />}
    </button>
  );
}

/** Arabic ⇄ English. Shows the other language's name in that language, as people look for it. */
export function LanguageToggle() {
  const other = lang === 'ar' ? 'en' : 'ar';
  return (
    <button type="button" onClick={() => setLang(other)} lang={other} title={other === 'en' ? 'English' : 'العربية'}
      className="flex h-10 items-center gap-1 rounded-xl px-1.5 text-sm font-medium text-ink-2 hover:bg-surface-2 hover:text-ink sm:gap-1.5 sm:px-2.5">
      <Languages className="size-5" aria-hidden />
      {/* Phones: a short code keeps the header on one line; the full name from tablet width up. */}
      <span className="sm:hidden" aria-hidden>{other === 'en' ? 'EN' : 'ع'}</span>
      <span className="sr-only sm:not-sr-only">{other === 'en' ? 'English' : 'العربية'}</span>
    </button>
  );
}

export function SelectField({ label, error, hint, optional, id, className, children, ...rest }: SelectHTMLAttributes<HTMLSelectElement> & FieldProps) {
  const autoId = useId();
  const fieldId = id ?? autoId;
  return (
    <FieldShell id={fieldId} label={label} error={error} hint={hint} optional={optional}>
      <select id={fieldId} aria-invalid={!!error} className={cx(inputClass, 'pe-8', className)} {...rest}>{children}</select>
    </FieldShell>
  );
}

// ───────── Dialog ─────────
/**
 * Centered dialog (bottom sheet on phones). Escape and the backdrop close it.
 * Drawn at the page level (portal), never inside the element that opened it: a dialog opened from inside
 * a form would otherwise nest its own form in it (the outer one got submitted), and a blurred header
 * would clip it. Submit events stop at the dialog for the same reason.
 */
export function Modal({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  const titleId = useId();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = overflow; };
  }, [onClose]);
  return createPortal(
    <div className="fixed inset-0 z-[1000] flex items-end justify-center p-0 sm:items-center sm:p-4" role="dialog" aria-modal aria-labelledby={titleId}
      onSubmit={(e) => e.stopPropagation()}>
      <button type="button" tabIndex={-1} aria-hidden onClick={onClose} className="absolute inset-0 cursor-default bg-black/50" />
      <div className={cx('relative max-h-[92vh] w-full overflow-y-auto rounded-t-card border border-line bg-surface p-6 shadow-xl sm:rounded-card', wide ? 'sm:max-w-2xl' : 'sm:max-w-md')}>
        <div className="mb-4 flex items-start justify-between gap-4">
          <h2 id={titleId} className="text-lg font-semibold">{title}</h2>
          <button type="button" onClick={onClose} className="text-muted hover:text-ink" aria-label={t('common.close')}><X className="size-5" /></button>
        </div>
        {children}
      </div>
    </div>,
    document.body,
  );
}

// ───────── Numbers ─────────
const statTones = {
  brand: 'bg-brand-50 text-brand-700 dark:bg-brand-900/40 dark:text-brand-300',
  amber: 'bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300',
  emerald: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300',
  red: 'bg-red-50 text-red-700 dark:bg-red-950/40 dark:text-red-300',
  violet: 'bg-violet-50 text-violet-700 dark:bg-violet-950/40 dark:text-violet-300',
};

/** A number with an icon; a link when `to` is given. */
export function StatTile({ Icon, label, value, to, tone = 'brand', hint, trend }: {
  Icon: LucideIcon; label: string; value?: number | string | null; to?: string; tone?: keyof typeof statTones; hint?: string;
  /** A small trend under the number (e.g. the last weeks), drawn in the tile's colour. */
  trend?: ReactNode;
}) {
  const body = (
    <>
      <span className={cx('flex size-10 shrink-0 items-center justify-center rounded-xl sm:size-12', statTones[tone])}><Icon className="size-5 sm:size-6" /></span>
      <span className="min-w-0">
        <span className="block text-sm text-muted">{label}</span>
        <span className="block text-2xl font-bold tabular-nums">{value === undefined || value === null ? '—' : typeof value === 'number' ? numberFormat.format(value) : value}</span>
        {hint && <span className="block truncate text-xs text-muted">{hint}</span>}
      </span>
      {trend && <span className="mt-1 block w-full sm:absolute sm:inset-x-5 sm:bottom-3 sm:mt-0 sm:w-auto sm:opacity-80">{trend}</span>}
    </>
  );
  // Phones: two tiles per row, icon above the number. Wider screens: icon beside it.
  const cls = cx('relative flex flex-col items-start gap-2 overflow-hidden rounded-card border border-line bg-surface p-4 shadow-card transition sm:flex-row sm:items-center sm:gap-4 sm:p-5',
    !!trend && 'sm:pb-14', !!to && 'hover:-translate-y-0.5 hover:shadow-lift');
  return to ? <Link to={to} className={cx(cls, 'transition hover:border-brand-300 hover:shadow-sm')}>{body}</Link> : <div className={cls}>{body}</div>;
}
