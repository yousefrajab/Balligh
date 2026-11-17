import { Link } from 'react-router';
import { LostPinIllustration } from '../components/illustrations';
import { buttonClass } from '../components/ui';
import { t } from '../i18n';

export function NotFoundPage() {
  return (
    <section className="mx-auto flex max-w-md flex-col items-center px-4 py-20 text-center">
      <LostPinIllustration className="max-w-xs" />
      <p className="mt-4 text-sm font-bold tracking-widest text-signal-600" dir="ltr">404</p>
      <h1 className="mt-2 text-3xl font-bold">{t('errors.pageNotFound')}</h1>
      <p className="mt-3 text-ink-2">{t('errors.pageNotFoundText')}</p>
      <div className="mt-8 flex flex-wrap justify-center gap-3">
        <Link to="/" className={buttonClass('primary')}>{t('common.home')}</Link>
        <Link to="/map" className={buttonClass('secondary')}>{t('nav.map')}</Link>
      </div>
    </section>
  );
}
