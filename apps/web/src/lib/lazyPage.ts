import { lazy, type ComponentType } from 'react';

/**
 * A route page loaded on demand. Pages are named exports, so pick the one we need.
 * If a chunk fails to load (a new version was deployed since the tab opened), reload once to get it.
 */
export function page<M extends Record<string, unknown>>(loader: () => Promise<M>, name: keyof M & string) {
  return lazy(async () => {
    try {
      const mod = await loader();
      sessionStorage.removeItem('balligh:chunk-reload');
      return { default: mod[name] as ComponentType };
    } catch (err) {
      // Offline: no reload (it would show the browser's error page); the page slot explains instead.
      if (navigator.onLine && !sessionStorage.getItem('balligh:chunk-reload')) {
        sessionStorage.setItem('balligh:chunk-reload', '1');
        window.location.reload();
      }
      throw err;
    }
  });
}
