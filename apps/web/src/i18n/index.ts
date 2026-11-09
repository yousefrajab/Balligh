import { ar } from './ar';
import { en } from './en';
import { EN_STRINGS } from './en-strings';

/**
 * Two languages: Arabic (default, right-to-left) and English (left-to-right).
 *
 * - `t('group.key')` looks up the shared dictionaries (ar.ts / en.ts); the API returns these keys as error codes.
 * - `tr('نص عربي', ...args)` is page text: the Arabic sentence itself is the key (gettext style), so pages
 *   stay readable; en-strings.ts holds the English. `{0}`, `{1}` are filled with args.
 *
 * The language is chosen once per page load (switching reloads), so module-level constants and date
 * formats are always in the current language.
 */
export type Lang = 'ar' | 'en';
const STORAGE_KEY = 'balligh:lang';

function initialLang(): Lang {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved === 'ar' || saved === 'en') return saved;
  } catch { /* storage blocked */ }
  return 'ar';
}

export const lang: Lang = initialLang();
export const isRtl = lang === 'ar';
export const dir = isRtl ? 'rtl' : 'ltr';

if (typeof document !== 'undefined') {
  document.documentElement.lang = lang;
  document.documentElement.dir = dir;
  if (lang === 'en') document.title = 'Balligh';
}

export function setLang(next: Lang) {
  if (next === lang) return;
  try { localStorage.setItem(STORAGE_KEY, next); } catch { /* ignore */ }
  window.location.reload();
}

type Dict = { [k: string]: string | Dict };

function lookup(dict: unknown, key: string): string | undefined {
  let node = dict as string | Dict | undefined;
  for (const part of key.split('.')) node = typeof node === 'object' ? node[part] : undefined;
  return typeof node === 'string' ? node : undefined;
}

/** Dictionary text by key, with {placeholders}. Unknown keys show the key itself, so a gap is visible. */
export function t(key: string, vars?: Record<string, string | number>): string {
  let text = (lang === 'en' ? lookup(en, key) : undefined) ?? lookup(ar, key) ?? key;
  if (vars) for (const [k, v] of Object.entries(vars)) text = text.replaceAll(`{${k}}`, String(v));
  return text;
}

const missing = new Set<string>();

/** Page text: the Arabic source, translated when the page is in English. `{0}`… are filled with args. */
export function tr(source: string, ...args: (string | number | null | undefined)[]): string {
  let text = source;
  if (lang === 'en') {
    const english = EN_STRINGS[source];
    if (english !== undefined) text = english;
    else if (import.meta.env.DEV && !missing.has(source)) {
      missing.add(source);
      console.warn('[i18n] missing English for:', source);
    }
  }
  return args.length ? text.replace(/\{(\d+)\}/g, (_m, i: string) => (args[Number(i)] ?? '').toString()) : text;
}

/** Text for any error (ApiError code, validation key, or unknown). */
export function errorText(err: unknown): string {
  const e = err as { code?: string; fields?: Record<string, string> };
  // Validation errors outside a form with matching fields: show the actual reasons.
  if (e?.code === 'errors.validation' && e.fields && Object.keys(e.fields).length) {
    return Object.values(e.fields).map((k) => t(k)).join(' ');
  }
  return e?.code ? t(e.code) : t('errors.server');
}

/** A category's name in the current language. */
export function categoryName(c: { nameAr: string; nameEn?: string | null }): string;
export function categoryName(c: { nameAr: string; nameEn?: string | null } | null | undefined): string | undefined;
export function categoryName(c: { nameAr: string; nameEn?: string | null } | null | undefined) {
  if (!c) return undefined;
  return lang === 'en' && c.nameEn ? c.nameEn : c.nameAr;
}

/**
 * Arabic with Western digits (0-9), the same digits as report numbers and coordinates, whatever the
 * visitor's browser defaults to (some show ١٢٣, some 123; mixing them on one page looks broken).
 */
export const LOCALE = lang === 'en' ? 'en-GB' : 'ar-u-nu-latn';

export const numberFormat = new Intl.NumberFormat(LOCALE);
export const dateFormat = new Intl.DateTimeFormat(LOCALE, { dateStyle: 'medium' });
export const dateTimeFormat = new Intl.DateTimeFormat(LOCALE, { dateStyle: 'medium', timeStyle: 'short' });
