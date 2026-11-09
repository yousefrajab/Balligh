import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { ChevronDown } from 'lucide-react';
import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { Alert, Button, Card, cx, PageHeader } from '../../components/ui';
import { ListSkeleton } from '../../components/brand';
import { get } from '../../lib/api';
import { auditLabel, type AuditEntry } from '../../lib/admin';
import { dateTimeFormat, errorText, numberFormat, tr } from '../../i18n';

type Page = { entries: AuditEntry[]; total: number; page: number; pageSize: number; actions: string[] };

const ENTITY_LABEL: Record<string, string> = {
  Report: tr('بلاغ'), User: tr('مستخدم'), Organization: tr('منظمة'), OrganizationMember: tr('عضوية'), Area: tr('منطقة'), Category: tr('فئة'), Setting: tr('إعدادات'), DuplicateCandidate: tr('زوج مكرر'),
};

/** SPEC page 38: who did what and when, with the values before and after. */
export function AdminAuditPage() {
  const [params, setParams] = useSearchParams();
  const action = params.get('action') ?? '';
  const entityType = params.get('entityType') ?? '';
  const page = Number(params.get('page') ?? 1);
  const update = (changes: Record<string, string | null>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(changes)) { if (v) next.set(k, v); else next.delete(k); }
    setParams(next, { replace: true });
  };
  const qs = new URLSearchParams({ page: String(page), ...(action ? { action } : {}), ...(entityType ? { entityType } : {}) });
  const q = useQuery({ queryKey: ['admin', 'audit', qs.toString()], queryFn: () => get<Page>(`/admin/audit?${qs}`), placeholderData: keepPreviousData });
  const pages = q.data ? Math.max(1, Math.ceil(q.data.total / q.data.pageSize)) : 1;

  return (
    <>
      <PageHeader title={tr('سجل العمليات')} subtitle={tr('كل إجراء إداري أو مراجعة يُسجَّل بمنفّذه ووقته والقيم قبل التغيير وبعده.')} />
      <div className="mb-4 flex flex-wrap gap-2">
        <select aria-label={tr('الإجراء')} value={action} onChange={(e) => update({ action: e.target.value || null, page: null })} className="h-10 rounded-xl border border-line bg-surface px-3 text-sm">
          <option value="">{tr('كل الإجراءات')}</option>
          {q.data?.actions.map((a) => <option key={a} value={a}>{auditLabel(a)}</option>)}
        </select>
        <select aria-label={tr('النوع')} value={entityType} onChange={(e) => update({ entityType: e.target.value || null, page: null })} className="h-10 rounded-xl border border-line bg-surface px-3 text-sm">
          <option value="">{tr('كل الأنواع')}</option>
          {Object.entries(ENTITY_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
      </div>
      {q.isLoading && <ListSkeleton />}
      {q.isError && <Alert tone="error">{errorText(q.error)}</Alert>}
      {q.data && (
        <Card className={cx('p-0', q.isFetching && 'opacity-70')}>
          {q.data.entries.length === 0 && <p className="p-6 text-center text-muted">{tr('لا عمليات مطابقة.')}</p>}
          <ul className="divide-y divide-line">{q.data.entries.map((e) => <Entry key={e.id} entry={e} />)}</ul>
        </Card>
      )}
      {pages > 1 && (
        <nav className="mt-6 flex items-center justify-center gap-3" aria-label={tr('الصفحات')}>
          <Button variant="secondary" size="sm" disabled={page <= 1} onClick={() => update({ page: String(page - 1) })}>{tr('السابق')}</Button>
          <span className="text-sm text-ink-2">{tr('صفحة {0} من {1}', numberFormat.format(page), numberFormat.format(pages))}</span>
          <Button variant="secondary" size="sm" disabled={page >= pages} onClick={() => update({ page: String(page + 1) })}>{tr('التالي')}</Button>
        </nav>
      )}
    </>
  );
}

function Entry({ entry: e }: { entry: AuditEntry }) {
  const [open, setOpen] = useState(false);
  const hasDiff = e.before != null || e.after != null;
  return (
    <li>
      <button type="button" disabled={!hasDiff} onClick={() => setOpen((o) => !o)} aria-expanded={open}
        className="flex w-full flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3 text-start text-sm enabled:hover:bg-surface-2">
        <span className="font-medium">{auditLabel(e.action)}</span>
        <span className="text-muted">{ENTITY_LABEL[e.entityType] ?? e.entityType}{e.entityId ? ` #${e.entityId}` : ''}</span>
        <span className="text-ink-2">{e.user?.name ?? tr('النظام')}</span>
        <span className="ms-auto text-xs text-muted">{dateTimeFormat.format(new Date(e.createdAt))}{e.ip ? <span dir="ltr"> · {e.ip}</span> : null}</span>
        {hasDiff && <ChevronDown className={cx('size-4 text-muted transition', open && 'rotate-180')} />}
      </button>
      {open && (
        <div className="grid gap-3 px-4 pb-4 sm:grid-cols-2">
          <Json title={tr('قبل')} value={e.before} />
          <Json title={tr('بعد')} value={e.after} />
        </div>
      )}
    </li>
  );
}

function Json({ title, value }: { title: string; value: unknown }) {
  return (
    <div>
      <p className="mb-1 text-xs font-semibold text-muted">{title}</p>
      <pre dir="ltr" className="max-h-64 overflow-auto rounded-lg bg-surface-2 p-3 text-xs leading-5">{value == null ? '—' : JSON.stringify(value, null, 2)}</pre>
    </div>
  );
}
