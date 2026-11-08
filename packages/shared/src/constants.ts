/** Domain constants shared by the API and the web app (see docs/SPEC.md). */

export const REPORT_STATUSES = ['NEW', 'UNDER_REVIEW', 'VERIFIED', 'IN_PROGRESS', 'CLOSED', 'REJECTED', 'DUPLICATE'] as const;
export type ReportStatus = (typeof REPORT_STATUSES)[number];

export const SEVERITIES = ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'] as const;
export type Severity = (typeof SEVERITIES)[number];

export const PRIORITY_LEVELS = ['LOW', 'MEDIUM', 'HIGH', 'URGENT'] as const;
export type PriorityLevel = (typeof PRIORITY_LEVELS)[number];

/** Account-wide role. Organization roles live on the membership. */
export const USER_ROLES = ['USER', 'ADMIN'] as const;
export type UserRole = (typeof USER_ROLES)[number];

export const ORG_ROLES = ['REVIEWER', 'ORG_ADMIN'] as const;
export type OrgRole = (typeof ORG_ROLES)[number];

export const ORG_TYPES = ['MUNICIPALITY', 'NGO', 'CAMP_COMMITTEE', 'OTHER'] as const;
export type OrgType = (typeof ORG_TYPES)[number];

export const AREA_TYPES = ['NEIGHBORHOOD', 'CAMP', 'DISPLACEMENT_SITE'] as const;
export type AreaType = (typeof AREA_TYPES)[number];

/** How a report was analysed: image only, text only, or both (the research compares these). */
export const AI_METHODS = ['IMAGE', 'TEXT', 'IMAGE_TEXT'] as const;
export type AiMethod = (typeof AI_METHODS)[number];

/** Default categories (admins can add more). `NOT_A_PROBLEM` lets the AI say the photo shows no issue. */
export const DEFAULT_CATEGORIES = [
  { code: 'WASTE', nameAr: 'تراكم النفايات', nameEn: 'Waste accumulation', icon: 'trash-2', color: '#b45309', severityWeight: 0.6 },
  { code: 'WATER_POOLING', nameAr: 'تجمّع المياه', nameEn: 'Standing water', icon: 'droplets', color: '#0284c7', severityWeight: 0.7 },
  { code: 'BLOCKED_DRAIN', nameAr: 'انسداد المصارف', nameEn: 'Blocked drain', icon: 'waves', color: '#4f46e5', severityWeight: 0.7 },
  { code: 'SEWAGE_LEAK', nameAr: 'تسرّب مياه عادمة', nameEn: 'Sewage leak', icon: 'biohazard', color: '#7c2d12', severityWeight: 0.9 },
  { code: 'DAMAGED_WALKWAY', nameAr: 'تضرّر الممرات والطرق', nameEn: 'Damaged walkway', icon: 'construction', color: '#ca8a04', severityWeight: 0.5 },
  { code: 'ELECTRICAL_HAZARD', nameAr: 'خطر كهربائي', nameEn: 'Electrical hazard', icon: 'zap', color: '#dc2626', severityWeight: 1 },
  { code: 'WATER_SUPPLY', nameAr: 'مشكلة في مصدر المياه', nameEn: 'Water supply issue', icon: 'glass-water', color: '#0891b2', severityWeight: 0.8 },
  { code: 'PEST', nameAr: 'حشرات وقوارض', nameEn: 'Pests', icon: 'bug', color: '#65a30d', severityWeight: 0.6 },
  { code: 'OTHER', nameAr: 'مشكلة أخرى', nameEn: 'Other', icon: 'circle-help', color: '#64748b', severityWeight: 0.4 },
] as const;

/** Severity → 0..1 used in the priority formula. */
export const SEVERITY_SCORE: Record<Severity, number> = { LOW: 0.25, MEDIUM: 0.5, HIGH: 0.75, CRITICAL: 1 };

/** Priority score (0..100) → level. */
export function priorityLevel(score: number): PriorityLevel {
  if (score >= 80) return 'URGENT';
  if (score >= 60) return 'HIGH';
  if (score >= 40) return 'MEDIUM';
  return 'LOW';
}

export const LIMITS = {
  maxImages: 4,
  maxImageBytes: 8 * 1024 * 1024,
  descriptionMin: 10,
  descriptionMax: 2000,
} as const;

/** Notification kinds grouped as the user sees them in the profile settings. */
export const NOTIFICATION_GROUPS = ['reportUpdates', 'confirmations', 'messages', 'organization'] as const;
export type NotificationGroup = (typeof NOTIFICATION_GROUPS)[number];
/** inApp: the bell in the site · email · push: a notification on the device, even with the site closed. */
export type NotificationPrefs = Record<NotificationGroup, { inApp: boolean; email: boolean; push: boolean }>;

export const DEFAULT_NOTIFICATION_PREFS: NotificationPrefs = {
  reportUpdates: { inApp: true, email: true, push: true },
  confirmations: { inApp: true, email: false, push: true },
  messages: { inApp: true, email: true, push: true },
  organization: { inApp: true, email: true, push: true },
};

/** Stored preferences (possibly partial or from an older version) merged over the defaults. */
export function resolveNotificationPrefs(stored: unknown): NotificationPrefs {
  const out = structuredClone(DEFAULT_NOTIFICATION_PREFS);
  if (stored && typeof stored === 'object') {
    for (const g of NOTIFICATION_GROUPS) {
      const v = (stored as Record<string, { inApp?: unknown; email?: unknown; push?: unknown }>)[g];
      if (v && typeof v.inApp === 'boolean') out[g].inApp = v.inApp;
      if (v && typeof v.email === 'boolean') out[g].email = v.email;
      if (v && typeof v.push === 'boolean') out[g].push = v.push;
    }
  }
  return out;
}
