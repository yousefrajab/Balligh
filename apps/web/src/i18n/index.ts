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
  const code = (err as { code?: string })?.code;
  return code ? t(code) : t('errors.server');
}

export const numberFormat = new Intl.NumberFormat('ar');
export const dateFormat = new Intl.DateTimeFormat('ar', { dateStyle: 'medium' });
export const dateTimeFormat = new Intl.DateTimeFormat('ar', { dateStyle: 'medium', timeStyle: 'short' });
