import { Navigate, useLocation } from 'react-router';
import { useSession } from '../../auth/session';
import { NewReportPage } from '../app/NewReportPage';

/** `/report`: anyone can report (research doc 4.4.1). Signed-in users go to the full wizard in their account. */
export function GuestReportPage() {
  const { user } = useSession();
  const { search } = useLocation();
  if (user) return <Navigate to={`/app/reports/new${search}`} replace />;
  return <div className="mx-auto max-w-4xl px-4 py-8 sm:px-6"><NewReportPage /></div>;
}
