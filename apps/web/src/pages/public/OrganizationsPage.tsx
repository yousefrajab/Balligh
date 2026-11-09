import { useQuery } from '@tanstack/react-query';
import { Building2, ExternalLink, MapPin } from 'lucide-react';
import { Link } from 'react-router';
import { Alert, buttonClass } from '../../components/ui';
import { ListSkeleton } from '../../components/brand';
import { get } from '../../lib/api';
import { errorText, t, tr } from '../../i18n';

type Org = {
  id: number; name: string; type: string; description: string | null; website: string | null;
  areas: { id: number; name: string; type: string }[];
};

/** Public directory of participating organizations and the areas they cover. */
export function OrganizationsPage() {
  const q = useQuery({ queryKey: ['public', 'organizations'], queryFn: () => get<{ organizations: Org[] }>('/public/organizations') });

  return (
    <section className="mx-auto max-w-6xl px-4 py-14 sm:px-6">
      <div className="mb-10 max-w-2xl">
        <h1 className="text-4xl font-bold">{t('nav.organizations')}</h1>
        <p className="mt-3 text-lg text-ink-2">{tr('الجهات التي تراجع البلاغات وتتابعها في مناطقها.')}</p>
      </div>

      {q.isLoading && <ListSkeleton variant="cards" count={6} />}
      {q.isError && <Alert tone="error">{errorText(q.error)}</Alert>}
      {q.data && q.data.organizations.length === 0 && (
        <div className="rounded-card border border-dashed border-line p-10 text-center text-ink-2">{tr('لا توجد منظمات منشورة بعد.')}</div>
      )}

      <div className="grid gap-6 md:grid-cols-2">
        {q.data?.organizations.map((org) => (
          <article key={org.id} className="rounded-card border border-line bg-surface p-6">
            <div className="flex items-start gap-4">
              <span className="flex size-12 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-700 dark:bg-brand-900/40 dark:text-brand-300">
                <Building2 className="size-6" />
              </span>
              <div className="min-w-0">
                <h2 className="text-xl font-semibold">{org.name}</h2>
                <p className="text-sm text-brand-700 dark:text-brand-300">{t(`orgTypes.${org.type}`)}</p>
              </div>
            </div>
            {org.description && <p className="mt-4 leading-7 text-ink-2">{org.description}</p>}
            {org.areas.length > 0 && (
              <ul className="mt-4 flex flex-wrap gap-2">
                {org.areas.map((a) => (
                  <li key={a.id} className="inline-flex items-center gap-1 rounded-full bg-surface-2 px-3 py-1 text-sm">
                    <MapPin className="size-3.5" /> {a.name} · {t(`areaTypes.${a.type}`)}
                  </li>
                ))}
              </ul>
            )}
            {org.website && (
              <a href={org.website} target="_blank" rel="noopener noreferrer" className="mt-4 inline-flex items-center gap-1 text-sm font-medium text-brand-700 dark:text-brand-300">
                {tr('الموقع الإلكتروني')}{' '}<ExternalLink className="size-4" />
              </a>
            )}
          </article>
        ))}
      </div>

      <div className="mt-14 rounded-card bg-surface p-8 text-center">
        <h2 className="text-2xl font-bold">{tr('تريد أن تنضم منظمتك؟')}</h2>
        <p className="mt-2 text-ink-2">{tr('نعطي أعضاء المنظمة صلاحية مراجعة البلاغات في مناطقها ومتابعتها.')}</p>
        <Link to="/contact" className={`${buttonClass('primary')} mt-5`}>{tr('تواصل معنا')}</Link>
      </div>
    </section>
  );
}
