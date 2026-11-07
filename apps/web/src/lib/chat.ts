/** Chat types and the live-events connection (Server-Sent Events). */
import type { ReportStatus } from '@balligh/shared';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';

export type ChatMessage = {
  id: number;
  side: 'REPORTER' | 'STAFF' | 'SYSTEM';
  body: string;
  createdAt: string;
  mine: boolean;
  sender: string | null;
  aiAssisted?: boolean;
};

export type Thread = { side: 'REPORTER' | 'STAFF'; team: string; otherReadAt: string | null; messages: ChatMessage[] };

export type Conversation = {
  reportId: number; reference: string; status: ReportStatus; title: string; color: string; counterpart: string;
  area: string | null; thumbUrl: string | null; last: { body: string; side: string; createdAt: string } | null;
  lastMessageAt: string; unread: boolean;
};

export type PrivacyIssue = { type: 'phone' | 'email' | 'idNumber'; text: string };

/**
 * Keeps one EventSource open while signed in and refreshes the affected queries when the server
 * reports a new message or a read receipt. The browser reconnects by itself after a drop.
 */
export function useLiveEvents(enabled: boolean) {
  const qc = useQueryClient();
  useEffect(() => {
    if (!enabled || typeof EventSource === 'undefined') return;
    const es = new EventSource('/api/v1/events', { withCredentials: true });
    const onMessage = (e: MessageEvent) => {
      const data = JSON.parse(e.data) as { reportId: number };
      qc.invalidateQueries({ queryKey: ['chat', data.reportId] });
      qc.invalidateQueries({ queryKey: ['chat', 'inbox'] });
      qc.invalidateQueries({ queryKey: ['chat', 'unread'] });
      qc.invalidateQueries({ queryKey: ['notifications'] });
    };
    const onRead = (e: MessageEvent) => qc.invalidateQueries({ queryKey: ['chat', (JSON.parse(e.data) as { reportId: number }).reportId] });
    es.addEventListener('message', onMessage);
    es.addEventListener('read', onRead);
    return () => es.close();
  }, [enabled, qc]);
}
