/**
 * "Continue with Google", drawn to Google's branding rules (white button, the four-colour G, Google's
 * wording). It is a plain link to the server, which runs the whole sign-in: no Google script on the page.
 */
import { useQuery } from '@tanstack/react-query';
import { get } from '../lib/api';
import { tr } from '../i18n';
import { Alert, cx } from './ui';

export function useProviders() {
  return useQuery({ queryKey: ['auth', 'providers'], queryFn: () => get<{ google: boolean }>('/auth/google/providers'), staleTime: 5 * 60_000 });
}

export function GoogleLogo({ className = 'size-5' }: { className?: string }) {
  return (
    <svg viewBox="0 0 48 48" className={className} aria-hidden>
      <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.9 1.2 8 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
      <path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.9 1.2 8 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
      <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z" />
      <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
    </svg>
  );
}

/** The button, plus an "or" line above the email form. Hidden when Google is not set up on the server. */
export function SocialLogin({ next, remember = false, label }: { next?: string | null; remember?: boolean; label?: string }) {
  const p = useProviders();
  if (!p.data?.google) {
    // Development only: show where the button will be and what it needs.
    if (!import.meta.env.DEV || p.isLoading) return null;
    return (
      <div className="mb-6">
        <span className={cx(googleClass, 'cursor-not-allowed opacity-60')} aria-disabled title={tr('يتطلب ضبط GOOGLE_CLIENT_ID في إعدادات الخادم')}>
          <GoogleLogo />{label ?? tr('المتابعة باستخدام Google')}
        </span>
        <p className="mt-1.5 text-center text-xs text-muted">{tr('زر Google معطّل: لم يُضبط في إعدادات الخادم بعد (يظهر هذا التنبيه أثناء التطوير فقط).')}</p>
        <Or />
      </div>
    );
  }
  const q = new URLSearchParams({ next: next ?? '/app', ...(remember ? { remember: '1' } : {}) });
  return (
    <div className="mb-6">
      <a href={`/api/v1/auth/google/start?${q}`} className={googleClass}>
        <GoogleLogo />{label ?? tr('المتابعة باستخدام Google')}
      </a>
      <Or />
    </div>
  );
}

const googleClass = 'flex h-12 w-full items-center justify-center gap-3 rounded-xl border border-[#dadce0] bg-white px-4 font-medium text-[#1f1f1f] shadow-sm transition hover:bg-[#f8faff] hover:shadow focus-visible:outline-2 focus-visible:outline-brand-500 dark:border-[#8e918f] dark:bg-[#131314] dark:text-[#e3e3e3] dark:hover:bg-[#1f1f20]';

function Or() {
  return (
    <div className="mt-6 flex items-center gap-3 text-sm text-muted" aria-hidden>
      <span className="h-px flex-1 bg-line" />{tr('أو بالبريد الإلكتروني')}<span className="h-px flex-1 bg-line" />
    </div>
  );
}

/** What went wrong when Google sent the user back (/login?oauth=…). */
export function OAuthNotice({ code }: { code: string | null }) {
  if (!code) return null;
  const text: Record<string, string> = {
    cancelled: tr('ألغيت الدخول بحساب Google.'),
    failed: tr('تعذّر الدخول بحساب Google. حاول مرة أخرى.'),
    expired: tr('انتهت مهلة الدخول بحساب Google. حاول مرة أخرى.'),
    unverified: tr('بريد حساب Google هذا غير مؤكَّد لدى Google.'),
    suspended: tr('هذا الحساب موقوف. تواصل معنا.'),
    unavailable: tr('الدخول بحساب Google غير مفعّل حالياً.'),
  };
  return <div className="mb-4"><Alert tone={code === 'cancelled' ? 'info' : 'error'}>{text[code] ?? text.failed}</Alert></div>;
}
