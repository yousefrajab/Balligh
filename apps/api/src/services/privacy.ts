/**
 * Spots personal data in a chat message before it is sent (phone numbers, e-mail addresses, ID numbers),
 * so people do not share it by accident. Deterministic and offline: no message leaves the server for this.
 * The sender is warned and can still send; nothing is blocked.
 */

export type PrivacyIssue = { type: 'phone' | 'email' | 'idNumber'; text: string };

const toLatinDigits = (s: string) => s.replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660)).replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0));

export function findPersonalData(input: string): PrivacyIssue[] {
  // Report references (BL-2026-000012) and dates (2026-11-07, 7/11/2026) are numbers people quote, not personal data.
  const text = toLatinDigits(input)
    .replace(/\bBL-\d{4}-\d{6}\b/gi, ' ')
    .replace(/\b\d{4}[-/.]\d{1,2}[-/.]\d{1,2}\b|\b\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4}\b/g, ' ');
  const issues: PrivacyIssue[] = [];
  for (const m of text.matchAll(/[\w.+-]+@[\w-]+\.[\w.-]+/g)) issues.push({ type: 'email', text: m[0] });
  // Runs of digits, allowing spaces, dashes and a leading + (as people type phone numbers).
  for (const m of text.matchAll(/\+?\d[\d\s-]{6,}\d/g)) {
    const digits = m[0].replace(/\D/g, '');
    if (digits.length < 7 || digits.length > 15) continue;
    // Palestinian ID numbers are 9 digits; mobile numbers start with 05 / 9705 / 9725.
    const type = /^(9705|9725|05)/.test(digits) || m[0].startsWith('+') || digits.length >= 10 ? 'phone' : digits.length === 9 ? 'idNumber' : 'phone';
    issues.push({ type, text: m[0].trim() });
  }
  return issues;
}
