/**
 * The conversation between a reporter and the team responsible for the report.
 * Staff get two AI helpers: a drafted reply (edited and sent by them) and a summary of the thread.
 * Everyone gets a privacy warning when a message seems to contain a phone number, e-mail or ID.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, CheckCheck, FileText, Loader2, MessagesSquare, SendHorizontal, ShieldAlert, WandSparkles, X } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { get, post } from '../lib/api';
import type { ChatMessage, PrivacyIssue, Thread } from '../lib/chat';
import { errorText, numberFormat, LOCALE, tr } from '../i18n';
import { cx } from './ui';

const timeFmt = new Intl.DateTimeFormat(LOCALE, { hour: 'numeric', minute: '2-digit' });
const dayFmt = new Intl.DateTimeFormat(LOCALE, { weekday: 'long', day: 'numeric', month: 'long' });
const PRIVACY_LABEL = { phone: tr('رقم هاتف'), email: tr('بريد إلكتروني'), idNumber: tr('رقم هوية') } as const;

export function ChatPanel({ reportId, className, tall = false }: { reportId: number; className?: string; tall?: boolean }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['chat', reportId], queryFn: () => get<Thread>(`/conversations/${reportId}`) });
  const [text, setText] = useState('');
  const [aiDraft, setAiDraft] = useState<string | null>(null);
  const [summary, setSummary] = useState<{ summary: string; pending: string[] } | null>(null);
  const [issues, setIssues] = useState<PrivacyIssue[]>([]);
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const staff = q.data?.side === 'STAFF';
  const messages = q.data?.messages ?? [];

  // Mark as read whenever new messages from the other side are shown.
  const lastOtherId = [...messages].reverse().find((m) => !m.mine && m.side !== 'SYSTEM')?.id;
  useEffect(() => {
    if (lastOtherId === undefined) return;
    post(`/conversations/${reportId}/read`).then(() => qc.invalidateQueries({ queryKey: ['chat', 'unread'] })).catch(() => {});
  }, [lastOtherId, reportId, qc]);

  // Keep the newest message in view.
  useLayoutEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages.length]);

  // Privacy check while typing (debounced; nothing is blocked).
  useEffect(() => {
    if (!/\d{3}|@/.test(text)) return;
    const id = setTimeout(() => post<{ issues: PrivacyIssue[] }>('/conversations/check', { body: text }).then((r) => setIssues(r.issues)).catch(() => {}), 400);
    return () => clearTimeout(id);
  }, [text]);

  const send = useMutation({
    mutationFn: () => post(`/conversations/${reportId}/messages`, { body: text.trim(), aiAssisted: aiDraft !== null }),
    onSuccess: () => {
      setText(''); setAiDraft(null); setIssues([]);
      qc.invalidateQueries({ queryKey: ['chat', reportId] });
      qc.invalidateQueries({ queryKey: ['chat', 'inbox'] });
      inputRef.current?.focus();
    },
  });
  const suggest = useMutation({
    mutationFn: () => post<{ reply: string; model: string }>(`/conversations/${reportId}/suggest-reply`),
    onSuccess: (r) => { setText(r.reply); setAiDraft(r.reply); inputRef.current?.focus(); },
  });
  const summarize = useMutation({
    mutationFn: () => post<{ summary: string; pending: string[] }>(`/conversations/${reportId}/summary`),
    onSuccess: setSummary,
  });

  // No digits or @ left in the text: nothing to warn about (derived, no extra render).
  const shownIssues = /\d{3}|@/.test(text) ? issues : [];
  const lastMine = [...messages].reverse().find((m) => m.mine);
  const seen = !!(lastMine && q.data?.otherReadAt && new Date(q.data.otherReadAt) >= new Date(lastMine.createdAt));
  const canSend = text.trim().length > 0 && !send.isPending;

  return (
    <section className={cx('flex flex-col overflow-hidden rounded-card border border-line bg-surface', className)} aria-label={tr('المحادثة')}>
      <header className="flex items-center gap-3 border-b border-line px-4 py-3">
        <span className="flex size-9 items-center justify-center rounded-full bg-brand-50 text-brand-700 dark:bg-brand-900/40 dark:text-brand-300"><MessagesSquare className="size-5" /></span>
        <div className="min-w-0 flex-1">
          <h2 className="truncate font-semibold">{staff ? tr('المحادثة مع المُبلّغ') : tr('تواصل مع {0}', q.data?.team ?? tr('الجهة المختصة'))}</h2>
          <p className="truncate text-xs text-muted">{staff ? tr('باسم {0}', q.data?.team ?? tr('الفريق')) : tr('يرد عليك فريق المنظمة المسؤولة عن منطقتك')}</p>
        </div>
        {staff && messages.length > 2 && (
          <button type="button" onClick={() => summarize.mutate()} disabled={summarize.isPending}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-brand-700 hover:bg-brand-50 dark:text-brand-300 dark:hover:bg-brand-900/30">
            {summarize.isPending ? <Loader2 className="size-4 animate-spin" /> : <FileText className="size-4" />}{' '}{tr('لخّص')}
          </button>
        )}
      </header>

      {summary && (
        <div className="relative border-b border-line bg-surface-2 px-4 py-3 text-sm">
          <button type="button" onClick={() => setSummary(null)} className="absolute top-2 end-2 text-muted hover:text-ink" aria-label={tr('إخفاء الملخص')}><X className="size-4" /></button>
          <p className="mb-1 text-xs font-semibold text-muted">{tr('ملخص المحادثة (آلي)')}</p>
          <p className="leading-6">{summary.summary}</p>
          {summary.pending.length > 0 && <ul className="mt-1 list-inside list-disc text-ink-2">{summary.pending.map((p) => <li key={p}>{p}</li>)}</ul>}
        </div>
      )}

      <div ref={listRef} className={cx('flex-1 space-y-1.5 overflow-y-auto px-3 py-4', tall ? 'min-h-0' : 'max-h-[26rem] min-h-48')} aria-live="polite">
        {q.isLoading && <p className="text-center text-sm text-muted"><Loader2 className="inline size-4 animate-spin" /></p>}
        {q.isError && <p className="text-center text-sm text-red-600">{errorText(q.error)}</p>}
        {q.data && messages.length === 0 && (
          <p className="mx-auto max-w-xs py-8 text-center text-sm text-muted">
            {staff ? tr('لا رسائل بعد. يمكنك سؤال المُبلّغ عن تفاصيل أو إخباره بما يحدث.') : tr('لديك سؤال أو معلومة إضافية عن البلاغ؟ اكتبها هنا وسيرد عليك الفريق المختص.')}
          </p>
        )}
        {messages.map((m, i) => <Bubble key={m.id} m={m} prev={messages[i - 1]} staff={staff} />)}
        {seen && <p className="flex items-center justify-end gap-1 text-[11px] text-muted"><CheckCheck className="size-3.5 text-brand-600" />{' '}{tr('قُرئت')}</p>}
      </div>

      <form className="border-t border-line p-3" onSubmit={(e) => { e.preventDefault(); if (canSend) send.mutate(); }}>
        {shownIssues.length > 0 && (
          <p className="mb-2 flex items-start gap-2 rounded-lg bg-amber-50 p-2 text-xs text-amber-800 dark:bg-amber-950/40 dark:text-amber-200" role="alert">
            <ShieldAlert className="mt-0.5 size-4 shrink-0" />
            {tr('تحتوي رسالتك على')}{' '}{[...new Set(shownIssues.map((x) => PRIVACY_LABEL[x.type]))].join(tr(' و'))}{tr('. لا حاجة لمشاركة بياناتك الشخصية هنا؛ يمكنك حذفها قبل الإرسال.')}
          </p>
        )}
        {aiDraft !== null && (
          <p className="mb-2 flex items-center gap-1.5 text-xs text-brand-700 dark:text-brand-300">
            <WandSparkles className="size-3.5" />{' '}{tr('مسودة مقترحة آلياً. راجعها وعدّلها قبل الإرسال.')}
            <button type="button" className="ms-auto text-muted hover:text-ink" onClick={() => { setText(''); setAiDraft(null); }}>{tr('تجاهل')}</button>
          </p>
        )}
        {send.isError && <p className="mb-2 text-xs text-red-600">{errorText(send.error)}</p>}
        {suggest.isError && <p className="mb-2 text-xs text-red-600">{errorText(suggest.error)}</p>}
        <div className="flex items-end gap-2">
          {staff && (
            <button type="button" onClick={() => suggest.mutate()} disabled={suggest.isPending} title={tr('اقترح رداً')} aria-label={tr('اقترح رداً')}
              className="flex size-11 shrink-0 items-center justify-center rounded-xl border border-line text-brand-700 hover:bg-brand-50 disabled:opacity-60 dark:text-brand-300 dark:hover:bg-brand-900/30">
              {suggest.isPending ? <Loader2 className="size-5 animate-spin" /> : <WandSparkles className="size-5" />}
            </button>
          )}
          <label className="sr-only" htmlFor={`chat-${reportId}`}>{tr('رسالتك')}</label>
          <textarea id={`chat-${reportId}`} ref={inputRef} value={text} rows={1} maxLength={2000}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); if (canSend) send.mutate(); } }}
            placeholder={staff ? tr('اكتب رداً للمُبلّغ…') : tr('اكتب رسالتك…')}
            className="max-h-36 min-h-11 flex-1 resize-none rounded-xl border border-line bg-surface-2 px-3 py-2.5 text-sm leading-6 focus:border-brand-500 focus:bg-surface focus:outline-none [field-sizing:content]" />
          <button type="submit" disabled={!canSend} aria-label={tr('إرسال')}
            className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-brand-700 text-white hover:bg-brand-800 disabled:opacity-40 dark:bg-brand-500">
            {send.isPending ? <Loader2 className="size-5 animate-spin" /> : <SendHorizontal className="size-5 -scale-x-100" />}
          </button>
        </div>
      </form>
    </section>
  );
}

function Bubble({ m, prev, staff }: { m: ChatMessage; prev?: ChatMessage; staff: boolean }) {
  const d = new Date(m.createdAt);
  const newDay = !prev || new Date(prev.createdAt).toDateString() !== d.toDateString();
  const grouped = prev && !newDay && prev.side === m.side && prev.mine === m.mine && d.getTime() - new Date(prev.createdAt).getTime() < 5 * 60_000;
  return (
    <>
      {newDay && <p className="py-2 text-center text-[11px] font-medium text-muted">{dayFmt.format(d)}</p>}
      {m.side === 'SYSTEM' ? (
        <p className="mx-auto w-fit max-w-[85%] rounded-full bg-surface-2 px-3 py-1 text-center text-xs text-ink-2">{m.body}</p>
      ) : (
        <div className={cx('flex', m.mine ? 'justify-end' : 'justify-start', !grouped && 'pt-1.5')}>
          <div className={cx('max-w-[82%] rounded-2xl px-3.5 py-2 text-sm leading-6',
            m.mine ? 'rounded-ee-md bg-brand-700 text-white dark:bg-brand-600' : 'rounded-es-md bg-surface-2 text-ink')}>
            {!grouped && !m.mine && m.sender && (
              <p className="mb-0.5 text-xs font-semibold text-brand-700 dark:text-brand-300">{m.sender}{m.side === 'STAFF' && !staff ? tr(' · الفريق') : ''}</p>
            )}
            <p className="whitespace-pre-line break-words">{m.body}</p>
            <p className={cx('mt-0.5 flex items-center gap-1 text-[10px]', m.mine ? 'text-white/70' : 'text-muted')}>
              {timeFmt.format(d)}
              {m.mine && <Check className="size-3" />}
              {staff && m.aiAssisted && <span title={tr('بدأ من مسودة مقترحة آلياً')}><WandSparkles className="size-3" /></span>}
            </p>
          </div>
        </div>
      )}
    </>
  );
}

/** Unread conversation count, for the navigation badge. */
export function useChatUnread(enabled = true) {
  return useQuery({ queryKey: ['chat', 'unread'], queryFn: () => get<{ reporter: number; staff: number; total: number }>('/conversations/unread-count'), enabled, refetchInterval: 60_000 });
}

export const unreadLabel = (n: number) => (n > 99 ? '99+' : numberFormat.format(n));
