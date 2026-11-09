/** The reporter's contact details (staff only). */
import {
  Mail, Phone, User, Users } from 'lucide-react';
import { Card } from '../../../components/ui';
import type { ReviewDetails } from '../../../lib/review';
import { dateFormat, numberFormat, tr } from '../../../i18n';

export function AuthorCard({ d }: { d: ReviewDetails }) {
  const a = d.author;
  return (
    <Card>
      <h2 className="mb-3 flex items-center gap-2 text-lg font-semibold"><User className="size-5 text-brand-600" />{' '}{tr('المُبلّغ')}</h2>
      {!a ? <p className="text-sm text-muted">{tr('حساب محذوف.')}</p> : (
        <div className="space-y-2 text-sm">
          <p className="font-semibold">{a.name}</p>
          <p className="flex items-center gap-2 text-ink-2"><Mail className="size-4" /> <a href={`mailto:${a.email}`} dir="ltr" className="hover:underline">{a.email}</a></p>
          {a.phone && <p className="flex items-center gap-2 text-ink-2"><Phone className="size-4" /> <a href={`tel:${a.phone}`} dir="ltr" className="hover:underline">{a.phone}</a></p>}
          <p className="flex items-center gap-2 text-muted"><Users className="size-4" /> {numberFormat.format(a.reportsCount)}{' '}{tr('بلاغ · عضو منذ')}{' '}{dateFormat.format(new Date(a.createdAt))}</p>
          <p className="text-xs text-muted">{tr('لا تظهر هذه البيانات لأي جهة عامة.')}</p>
        </div>
      )}
    </Card>
  );
}

// ───────── Internal notes ─────────
