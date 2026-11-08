/**
 * Reports sent from this device without an account: their private tracking links, so the visitor can
 * find them again (only on this device; the link itself is what grants access).
 */
const KEY = 'balligh:guest-reports';
export type GuestReport = { reference: string; key: string; at: string };

export function guestReports(): GuestReport[] {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '[]') as GuestReport[];
  } catch {
    return [];
  }
}

export function rememberGuestReport(reference: string, key: string) {
  try {
    const list = [{ reference, key, at: new Date().toISOString() }, ...guestReports().filter((r) => r.reference !== reference)].slice(0, 20);
    localStorage.setItem(KEY, JSON.stringify(list));
  } catch { /* storage blocked: the link shown on screen still works */ }
}

export const trackPath = (r: { reference: string; key: string }) => `/track/${r.reference}?key=${encodeURIComponent(r.key)}`;
