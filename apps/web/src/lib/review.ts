/** Types for the reviewer workspace and notifications. */
import { DEFAULT_CATEGORIES, type PriorityLevel, type ReportStatus, type Severity } from '@balligh/shared';
import { t, lang } from '../i18n';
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
  pendingDuplicates: number;
  avgHoursToReview: number | null;
  myActionsWeek: number;
  myResolved: number;
  openHealthAlerts: number;
  avgHoursToResolve: number | null;
  resolutionRate: number | null;
  satisfaction: { average: number | null; ratings: number; reopened: number };
  oldestWaiting: { id: number; reference: string; createdAt: string } | null;
  openByArea: { areaId: number | null; name: string | null; count: number }[];
  trend: { start: string; received: number; resolved: number }[];
  recent: { toStatus: ReportStatus; at: string; by: string | null; reportId: number; reference: string; category: (Category & { icon?: string }) | null }[];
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
  /** false for an overseeing system admin: the responsible organization's team does the work. */
  canAct: boolean;
  duplicateOf: { id: number; reference: string; status: ReportStatus } | null;
  duplicates: { id: number; reference: string; createdAt: string }[];
  candidates: { id: number; otherId: number; otherReference: string; totalScore: number }[];
};

export type DuplicatePair = {
  id: number;
  reportId: number;
  matchId: number;
  distanceMeters: number;
  hoursApart: number;
  categoryScore: number;
  textScore: number | null;
  imageScore: number | null;
  totalScore: number;
  decision: 'PENDING' | 'CONFIRMED' | 'REJECTED';
  decidedAt: string | null;
  report: QueueReport;
  match: QueueReport;
};

export type MapPoint = {
  id: number; reference: string; status: ReportStatus; latitude: number; longitude: number;
  priorityScore: number; priorityLevel: PriorityLevel; severity: Severity | null; summary: string; createdAt: string;
  confirmationsCount: number; category: { code: string; nameAr: string; color: string } | null;
};

export type ReviewArea = { id: number; name: string; type: string; polygon?: GeoJSON.Geometry; organization?: { name: string } };

export type Notification = { id: number; type: string; data: Record<string, unknown>; readAt: string | null; createdAt: string };

/** The sentence for a notification (texts live in the dictionary, so old notifications follow wording changes). */
export function notificationText(n: Notification): string {
  const d = n.data as Record<string, string | number | null>;
  // Notifications store the category's Arabic name; show the English one for the built-in categories.
  const category = String(d.category ?? '');
  const shown = lang === 'en' ? (DEFAULT_CATEGORIES.find((c) => c.nameAr === category)?.nameEn ?? category) : category;
  const vars = { reference: String(d.reference ?? ''), category: shown, count: String(d.count ?? ''), to: d.to ? t(`status.${d.to}`) : '' };
  switch (n.type) {
    case 'report.statusChanged': return t('notifications.statusChanged', vars);
    case 'report.categoryChanged': return t('notifications.categoryChanged', vars);
    case 'report.confirmed': return t('notifications.confirmed', vars);
    case 'report.markedDuplicate': return t('notifications.markedDuplicate', { ...vars, original: String(d.original ?? '') });
    case 'report.reopened': return t('notifications.reopened', { reference: String(d.reference ?? ''), comment: String(d.comment ?? '') });
    case 'chat.message': return t('notifications.chatMessage', { reference: String(d.reference ?? ''), team: String(d.team ?? '') });
    case 'org.added': return t('notifications.orgAdded', { organization: String(d.organization ?? ''), role: t(`roles.${d.role}`) });
    case 'report.analysisDone':
      if (d.severity === 'HIGH' || d.severity === 'CRITICAL') return t('notifications.analysisDoneSevere', { ...vars, severity: t(`severity.${d.severity}`) });
      return t(d.category ? 'notifications.analysisDoneWithCategory' : 'notifications.analysisDone', vars);
    case 'report.received': return t('notifications.received', vars);
    case 'health.alert': return t('notifications.healthAlert', { area: String(d.area ?? ''), level: t(`healthLevel.${String(d.level ?? 'WARNING')}`) });
    case 'report.urgentInArea': return t('notifications.urgentInArea', { ...vars, area: String(d.area ?? ''), severity: d.severity ? t(`severity.${d.severity}`) : '' });
    default: return n.type;
  }
}

/**
 * Where a notification in the bell opens — the same page as the button in its email (services/messages.ts).
 * A reporter's news opens their report; team alerts open the review page; a team message opens the thread.
 */
export function notificationLink(n: { type: string; data: Record<string, unknown> }) {
  const reportId = n.data.reportId as number | undefined;
  switch (n.type) {
    case 'health.alert': return '/app/review/health';
    case 'org.added': return n.data.role === 'ORG_ADMIN' && n.data.organizationId ? `/app/org/${n.data.organizationId}` : '/app/review';
    case 'chat.message': return reportId ? `/app/messages/${reportId}` : '/app/messages';
    case 'report.reopened':
    case 'report.urgentInArea': return reportId ? `/app/review/${reportId}` : '/app/review';
    case 'test': return '/app/profile';
    default: return reportId ? `/app/reports/${reportId}` : '/app/reports';
  }
}
