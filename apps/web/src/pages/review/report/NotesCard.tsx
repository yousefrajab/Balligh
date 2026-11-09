/** Internal notes, never shown to the reporter. */
import { useMutation } from '@tanstack/react-query';
import {
  Clock, MessageSquareText,
  Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Alert, Button, Card } from '../../../components/ui';
import { del, post } from '../../../lib/api';
import { timeAgo } from '../../../lib/reports';
import type { ReviewDetails } from '../../../lib/review';
import { errorText, tr } from '../../../i18n';

export function NotesCard({ d, onChanged }: { d: ReviewDetails; onChanged: () => void }) {
  const [body, setBody] = useState('');
  const add = useMutation({ meta: { success: tr('أُضيفت الملاحظة.') }, mutationFn: () => post(`/review/reports/${d.report.id}/notes`, { body }), onSuccess: () => { setBody(''); onChanged(); } });
  const remove = useMutation({ meta: { success: tr('حُذفت الملاحظة.'), errorToast: true }, mutationFn: (noteId: number) => del(`/review/notes/${noteId}`), onSuccess: onChanged });

  return (
    <Card>
      <h2 className="mb-1 flex items-center gap-2 text-lg font-semibold"><MessageSquareText className="size-5 text-brand-600" />{' '}{tr('ملاحظات داخلية')}</h2>
      <p className="mb-4 text-sm text-muted">{tr('للمراجعين فقط، لا يراها صاحب البلاغ.')}</p>
      {d.notes.length > 0 && (
        <ul className="mb-4 space-y-3">
          {d.notes.map((n) => (
            <li key={n.id} className="rounded-xl bg-surface-2 p-3">
              <div className="mb-1 flex items-center gap-2 text-xs text-muted">
                <b className="text-ink-2">{n.by ?? tr('مراجع')}</b>
                <span className="inline-flex items-center gap-1"><Clock className="size-3" /> {timeAgo(n.createdAt)}</span>
                {n.mine && (
                  <button onClick={() => remove.mutate(n.id)} disabled={remove.isPending} className="ms-auto text-muted hover:text-red-600" aria-label={tr('حذف الملاحظة')}>
                    <Trash2 className="size-4" />
                  </button>
                )}
              </div>
              <p className="whitespace-pre-line text-sm">{n.body}</p>
            </li>
          ))}
        </ul>
      )}
      <form onSubmit={(e) => { e.preventDefault(); add.mutate(); }} className="space-y-2">
        <textarea value={body} onChange={(e) => setBody(e.target.value)} rows={2} maxLength={2000} placeholder={tr('اكتب ملاحظة للفريق…')}
          className="w-full rounded-xl border border-line bg-surface p-3 text-sm focus:border-brand-500 focus:outline-none" />
        {add.isError && <Alert tone="error">{errorText(add.error)}</Alert>}
        <Button size="sm" type="submit" loading={add.isPending} disabled={body.trim().length < 2}>{tr('إضافة ملاحظة')}</Button>
      </form>
    </Card>
  );
}
