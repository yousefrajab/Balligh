import { MapPinOff } from 'lucide-react';
import { Link } from 'react-router';
import { buttonClass } from '../components/ui';
import { t } from '../i18n';

export function NotFoundPage() {
  return (
    <section className="mx-auto flex max-w-md flex-col items-center px-4 py-24 text-center">
      <MapPinOff className="size-16 text-brand-600" />
      <h1 className="mt-6 text-3xl font-bold">{t('errors.pageNotFound')}</h1>
      <p className="mt-3 text-ink-2">{t('errors.pageNotFoundText')}</p>
      <Link to="/" className={`${buttonClass('primary')} mt-8`}>{t('common.home')}</Link>
    </section>
  );
}
