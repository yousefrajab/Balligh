import { Component, Suspense, type ReactNode } from 'react';
import { Outlet, useLocation } from 'react-router';
import { PageLoading } from './brand';
import { tr } from '../i18n';

/**
 * A layout's page slot: pages are loaded on demand, the header and menus stay on screen meanwhile.
 * If a page crashes, only the page area shows an apology (never a blank screen); moving to another
 * page clears it.
 */
export function PageOutlet() {
  const { pathname } = useLocation();
  return (
    <PageErrorBoundary key={pathname}>
      <Suspense fallback={<PageLoading />}><Outlet /></Suspense>
    </PageErrorBoundary>
  );
}

class PageErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: unknown) {
    console.error('page crashed', error);
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div role="alert" className="mx-auto my-16 max-w-md rounded-card border border-line bg-surface p-8 text-center">
        <p className="text-lg font-semibold">{tr('تعذّر عرض هذه الصفحة')}</p>
        <p className="mt-2 text-sm text-ink-2">
          {navigator.onLine ? tr('حدث خطأ غير متوقع. أعد تحميل الصفحة، وإن تكرر الأمر أخبرنا من صفحة «تواصل معنا».') : tr('لا يوجد اتصال بالإنترنت وهذه الصفحة لم تُحفظ على جهازك بعد.')}
        </p>
        <button type="button" onClick={() => window.location.reload()}
          className="mt-5 inline-flex h-10 items-center rounded-xl bg-brand-600 px-5 text-sm font-semibold text-white hover:bg-brand-700">
          {tr('إعادة التحميل')}
        </button>
      </div>
    );
  }
}
