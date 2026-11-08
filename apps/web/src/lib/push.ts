/**
 * Notifications on this device while the site is closed (Web Push). The browser asks the user once;
 * after that our server can reach this device through the browser's push service.
 */
import { ApiError, get, post } from './api';

export type PushState =
  | 'unsupported'   // old browser, or iPhone Safari outside an installed app
  | 'unavailable'   // the server has push switched off (no keys)
  | 'denied'        // the user blocked notifications for this site
  | 'off'           // possible, not enabled on this device yet
  | 'on';

export const isIos = () => /iPad|iPhone|iPod/.test(navigator.userAgent);
const isStandalone = () => window.matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;
/** On iPhone, Apple allows web notifications only inside an app added to the home screen (iOS 16.4+). */
export const needsInstallFirst = () => isIos() && !isStandalone();

function supported() {
  return 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
}

async function registration() {
  // The app registers the service worker on load; wait for it (it may still be installing).
  return navigator.serviceWorker.ready;
}

export async function pushState(): Promise<PushState> {
  if (!supported()) return 'unsupported';
  const { enabled } = await get<{ enabled: boolean }>('/push/key');
  if (!enabled) return 'unavailable';
  if (Notification.permission === 'denied') return 'denied';
  const sub = await (await registration()).pushManager.getSubscription();
  return sub && Notification.permission === 'granted' ? 'on' : 'off';
}

function keyBytes(base64url: string) {
  const pad = '='.repeat((4 - (base64url.length % 4)) % 4);
  const raw = atob((base64url + pad).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

/** Asks permission (must follow a click), subscribes this device and registers it with the server. */
export async function enablePush(): Promise<PushState> {
  if (!supported()) return 'unsupported';
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') return permission === 'denied' ? 'denied' : 'off';
  const { publicKey } = await get<{ publicKey: string | null }>('/push/key');
  if (!publicKey) return 'unavailable';
  const reg = await registration();
  let sub: PushSubscription;
  try {
    sub = (await reg.pushManager.getSubscription())
      ?? await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) });
  } catch {
    // e.g. a private/incognito window, where browsers refuse push without saying why.
    throw new ApiError(0, 'push.failed');
  }
  await post('/push/subscribe', sub.toJSON());
  return 'on';
}

export async function disablePush(): Promise<PushState> {
  const sub = await (await registration()).pushManager.getSubscription();
  if (sub) {
    await post('/push/unsubscribe', { endpoint: sub.endpoint }).catch(() => undefined);
    await sub.unsubscribe();
  }
  return 'off';
}

export const sendTestPush = () => post<{ sent: number }>('/push/test');
