import { useQuery } from '@tanstack/react-query';
import { MapPin, ServerCrash, CheckCircle2 } from 'lucide-react';
import { DEFAULT_CATEGORIES } from '@balligh/shared';

type Health = { status: string; database: string; ai: string };

/** Temporary start page for phase 0: proves the web app, the API and the database are wired together. */
export default function App() {
  const health = useQuery({
    queryKey: ['health'],
    queryFn: async (): Promise<Health> => (await fetch('/api/v1/health')).json(),
  });

  return (
    <main className="mx-auto flex min-h-screen max-w-3xl flex-col items-center justify-center gap-8 p-6 text-center">
      <div className="flex size-16 items-center justify-center rounded-2xl bg-brand-600 text-white shadow-lg">
        <MapPin className="size-8" />
      </div>
      <div>
        <h1 className="text-4xl font-bold">بلّغ</h1>
        <p className="mt-3 text-lg text-ink-2">منصة ذكية لرصد المشكلات في الأحياء ومواقع النزوح وتوثيقها</p>
      </div>

      <div className="w-full rounded-card border border-line bg-surface p-5 text-start shadow-sm">
        <h2 className="mb-3 font-semibold">حالة النظام</h2>
        {health.isLoading && <p className="text-muted">جارٍ الفحص…</p>}
        {health.isError && (
          <p className="flex items-center gap-2 text-red-600"><ServerCrash className="size-5" /> الخادم غير متاح</p>
        )}
        {health.data && (
          <ul className="space-y-1 text-ink-2">
            <li className="flex items-center gap-2"><CheckCircle2 className="size-5 text-brand-600" /> الخادم: يعمل</li>
            <li>قاعدة البيانات: {health.data.database === 'ok' ? 'متصلة' : 'غير متصلة'}</li>
            <li>الذكاء الاصطناعي: {health.data.ai === 'live' ? 'Gemini (مباشر)' : 'وضع تجريبي'}</li>
          </ul>
        )}
      </div>

      <div className="flex flex-wrap justify-center gap-2">
        {DEFAULT_CATEGORIES.map((c) => (
          <span key={c.code} className="rounded-full px-3 py-1 text-sm text-white" style={{ background: c.color }}>
            {c.nameAr}
          </span>
        ))}
      </div>
    </main>
  );
}
