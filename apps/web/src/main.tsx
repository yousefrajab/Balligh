import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router';
import App from './App';
import './index.css';

const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: false } },
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <App />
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
