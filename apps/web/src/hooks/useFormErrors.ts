import { useState } from 'react';
import type { ZodType } from 'zod';
import { ApiError } from '../lib/api';
import { errorText, t } from '../i18n';

/**
 * Field errors for a form: validates on the client with the same Zod schema as the server,
 * and maps server 422 responses back onto the fields. Field values are translation keys.
 */
export function useFormErrors() {
  const [fields, setFields] = useState<Record<string, string>>({});
  const [general, setGeneral] = useState<string | null>(null);

  return {
    fields,
    general,
    reset() { setFields({}); setGeneral(null); },
    /** true when valid; otherwise shows the first problem of each field. */
    validate<T>(schema: ZodType<T>, value: unknown): boolean {
      const res = schema.safeParse(value);
      setGeneral(null);
      if (res.success) { setFields({}); return true; }
      const next: Record<string, string> = {};
      for (const issue of res.error.issues) next[String(issue.path[0] ?? '_')] ??= issue.message;
      setFields(next);
      return false;
    },
    fromApi(err: unknown) {
      if (err instanceof ApiError && err.status === 422 && Object.keys(err.fields).length) {
        setFields(err.fields);
        setGeneral(t('errors.validation'));
      } else {
        setGeneral(errorText(err));
      }
    },
  };
}
