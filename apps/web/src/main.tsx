import { MutationCache, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router';
import App from './App';
import { toast, Toaster } from './components/toast';
import { errorText } from './i18n';
import './index.css';

declare module '@tanstack/react-query' {
  interface Register {
    /** success: a toast shown when the action succeeds. errorToast: show failures as a toast too
     *  (for actions without their own error message on the page). */
    mutationMeta: { success?: string; errorToast?: boolean };
  }
}

const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: false } },
  mutationCache: new MutationCache({
    onSuccess: (_data, _vars, _ctx, mutation) => { if (mutation.meta?.success) toast.success(mutation.meta.success); },
    onError: (error, _vars, _ctx, mutation) => { if (mutation.meta?.errorToast) toast.error(errorText(error)); },
  }),
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <App />
        <Toaster />
      </BrowserRouter>
    </QueryClientProvider>
  </StrictMode>,
);

// Installable app, offline start and notifications (public/sw.js). In development it is registered
// with ?dev=1: notifications only, no caching (a cached page would hide the change you just made).
if ('serviceWorker' in navigator) {
  const url = import.meta.env.PROD ? '/sw.js' : '/sw.js?dev=1';
  window.addEventListener('load', () => { navigator.serviceWorker.register(url).catch(() => undefined); });
}
