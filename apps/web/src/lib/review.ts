/** Types for the reviewer workspace and notifications. */
import type { ReportStatus } from '@balligh/shared';
import { t } from '../i18n';
import type { Analysis, Category, HistoryEntry, Report } from './reports';

export type QueueReport = Report & { authorName: string | null };

export type QueuePage = {
  reports: QueueReport[];
  total: number;
  page: number;
  pageSize: number;
  countsByStatus: Partial<Record<ReportStatus, number>>;
};

export type ReviewStats = {
  countsByStatus: Partial<Record<ReportStatus, number>>;
  urgentOpen: number;
  newToday: number;
  myActionsToday: number;
  avgHoursToReview: number | null;
};

export type ReviewNote = { id: number; body: string; createdAt: string; by: string | null; mine: boolean };

export type ReviewDetails = {
  report: Report & { reviewedAt: string | null; closedAt: string | null; priorityOverride: boolean; isPubliclyVisible: boolean };
  author: { id: number; name: string; email: string; phone: string | null; createdAt: string; reportsCount: number } | null;
  analyses: (Analysis & { id: number; method: string; error: string | null; containsPeople: boolean | null })[];
  history: HistoryEntry[];
  notes: ReviewNote[];
  nearby: { id: number; reference: string; status: ReportStatus; category: Category | null; summary: string; latitude: number; longitude: number; distanceMeters: number; createdAt: string; thumbUrl: string | null }[];
  allowedTransitions: ReportStatus[];
};

export type ReviewArea = { id: number; name: string; type: string };

export type Notification = { id: number; type: string; data: Record<string, unknown>; readAt: string | null; createdAt: string };

/** Arabic sentence for a notification (texts live in the dictionary, so old notifications follow wording changes). */
export function notificationText(n: Notification): string {
  const d = n.data as Record<string, string | number | null>;
  const vars = { reference: String(d.reference ?? ''), category: String(d.category ?? ''), count: String(d.count ?? ''), to: d.to ? t(`status.${d.to}`) : '' };
  switch (n.type) {
    case 'report.statusChanged': return t('notifications.statusChanged', vars);
    case 'report.categoryChanged': return t('notifications.categoryChanged', vars);
    case 'report.confirmed': return t('notifications.confirmed', vars);
    case 'report.analysisDone': return t(d.category ? 'notifications.analysisDoneWithCategory' : 'notifications.analysisDone', vars);
    default: return n.type;
  }
}
