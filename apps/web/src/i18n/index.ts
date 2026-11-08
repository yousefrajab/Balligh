import { ar } from './ar';

type Dict = { [k: string]: string | Dict };

/**
 * Looks up "group.key" in the Arabic dictionary and fills {placeholders}.
 * Unknown keys fall back to the key itself, so a missing text is visible instead of blank.
 */
export function t(key: string, vars?: Record<string, string | number>): string {
  let node: string | Dict | undefined = ar as unknown as Dict;
  for (const part of key.split('.')) {
    node = typeof node === 'object' ? node[part] : undefined;
  }
  let text = typeof node === 'string' ? node : key;
  if (vars) for (const [k, v] of Object.entries(vars)) text = text.replaceAll(`{${k}}`, String(v));
  return text;
}

/** Arabic text for any error (ApiError code, validation key, or unknown). */
export function errorText(err: unknown): string {
  const e = err as { code?: string; fields?: Record<string, string> };
  // Validation errors outside a form with matching fields: show the actual reasons.
  if (e?.code === 'errors.validation' && e.fields && Object.keys(e.fields).length) {
    return Object.values(e.fields).map((k) => t(k)).join(' ');
  }
  return e?.code ? t(e.code) : t('errors.server');
}

/**
 * Arabic text with Western digits (0-9), the same digits as report numbers and coordinates, whatever
 * the visitor's browser defaults to (some show ١٢٣, some 123; mixing them on one page looks broken).
 */
export const LOCALE = 'ar-u-nu-latn';

export const numberFormat = new Intl.NumberFormat(LOCALE);
export const dateFormat = new Intl.DateTimeFormat(LOCALE, { dateStyle: 'medium' });
export const dateTimeFormat = new Intl.DateTimeFormat(LOCALE, { dateStyle: 'medium', timeStyle: 'short' });
