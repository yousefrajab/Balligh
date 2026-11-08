/**
 * Offline outbox (SPEC: work without a connection). A report written with no network is kept in
 * IndexedDB on this device — fields and photos — and sent automatically once the connection is back.
 * Each entry belongs to the signed-in user, so a shared phone never sends one person's report as another.
 */
import { useSyncExternalStore } from 'react';
import { api, ApiError } from './api';

export type QueuedReport = {
  id: number;
  userId: number;
  createdAt: string;
  fields: Record<string, string>;
  /** Photo bytes (not File objects: storing a picked File in IndexedDB can stall in some browsers). */
  images: StoredImage[];
  /** Set when the server refused it (e.g. validation): kept so the user can see why and delete it. */
  error?: string;
};

export type StoredImage = { name: string; type: string; data: ArrayBuffer };
export const imageBlob = (i: StoredImage) => new Blob([i.data], { type: i.type });

const DB = 'balligh';
const STORE = 'outbox';

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'id', autoIncrement: true });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function tx<T>(mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  return new Promise((resolve, reject) => {
    const req = run(db.transaction(STORE, mode).objectStore(STORE));
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

// ── A tiny store so every component showing the outbox updates together ──
let snapshot: QueuedReport[] = [];
let busy = false;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
async function refresh() {
  try {
    snapshot = await tx<QueuedReport[]>('readonly', (s) => s.getAll() as IDBRequest<QueuedReport[]>);
  } catch {
    snapshot = [];
  }
  emit();
}
const subscribe = (l: () => void) => { listeners.add(l); return () => listeners.delete(l); };

/** Reports waiting on this device for the given user. */
export function useOutbox(userId: number | undefined) {
  const all = useSyncExternalStore(subscribe, () => snapshot);
  return userId ? all.filter((r) => r.userId === userId) : [];
}

/** True while waiting reports are being sent. */
export const useOutboxSending = () => useSyncExternalStore(subscribe, () => busy);

export async function queueReport(userId: number, fields: Record<string, string>, files: File[]) {
  const images = await Promise.all(files.map(async (f) => ({ name: f.name, type: f.type, data: await f.arrayBuffer() })));
  await tx('readwrite', (s) => s.add({ userId, createdAt: new Date().toISOString(), fields, images }));
  await refresh();
}

export async function removeQueued(id: number) {
  await tx('readwrite', (s) => s.delete(id));
  await refresh();
}

/** True when a failure means "no connection" rather than "the server said no". */
export const isOffline = (err: unknown) => !navigator.onLine || (err instanceof ApiError && err.status === 0);

let sending: Promise<number> | null = null;

/**
 * Sends this user's waiting reports, oldest first. Stops at the first network failure (still offline);
 * a report the server refuses is kept with its error. Returns how many were sent.
 */
export function sendQueued(userId: number): Promise<number> {
  sending ??= (async () => {
    let sent = 0;
    busy = true;
    emit();
    try {
      await refresh();
      for (const r of snapshot.filter((x) => x.userId === userId && !x.error)) {
        const fd = new FormData();
        for (const [k, v] of Object.entries(r.fields)) fd.set(k, v);
        r.images.forEach((img) => fd.append('images', imageBlob(img), img.name));
        try {
          await api('/reports', { method: 'POST', body: fd });
          await removeQueued(r.id);
          sent++;
        } catch (err) {
          if (isOffline(err)) break;
          await tx('readwrite', (s) => s.put({ ...r, error: err instanceof ApiError ? err.code : 'errors.server' }));
          await refresh();
        }
      }
    } finally {
      sending = null;
      busy = false;
      emit();
    }
    return sent;
  })();
  return sending;
}

if (typeof indexedDB !== 'undefined') void refresh();
