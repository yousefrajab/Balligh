/** Types and helpers for the system admin pages. */
import type { ReportStatus } from '@balligh/shared';
import { ar } from '../i18n/ar';
import { en } from '../i18n/en';
import { lang } from '../i18n';

export type AdminStats = {
  users: number; newUsers: number; organizations: number;
  countsByStatus: Partial<Record<ReportStatus, number>>;
  reportsToday: number; reportsWeek: number;
  aiFailureRate: number | null; aiMode: 'live' | 'mock';
  pendingDuplicates: number; unreadMessages: number; unassignedOpen: number;
  recentActivity: { id: number; action: string; entityType: string; entityId: number | null; by: string | null; createdAt: string }[];
};

export type AdminOrganization = {
  id: number; name: string; slug: string; type: string; description: string | null; email: string | null; phone: string | null;
  website: string | null; isPublic: boolean; status: 'ACTIVE' | 'SUSPENDED'; createdAt: string;
  areasCount: number; membersCount: number; admins: string[]; openReports: number;
};

export type AdminCategory = {
  id: number; code: string; nameAr: string; nameEn: string; descriptionAr: string | null; icon: string; color: string;
  severityWeight: number; sortOrder: number; isActive: boolean; reportsCount: number;
};

export type AuditEntry = {
  id: number; action: string; entityType: string; entityId: number | null; before: unknown; after: unknown; ip: string | null;
  createdAt: string; user: { id: number; name: string } | null;
};

/** Audit actions contain dots ("report.status"), so they are looked up directly rather than through t(). */
export function auditLabel(action: string) {
  // Audit keys contain dots ('report.status'), so they are looked up directly rather than through t().
  const labels = (lang === 'en' ? en.audit : ar.audit) as Record<string, string>;
  return labels[action] ?? (ar.audit as Record<string, string>)[action] ?? action;
}
