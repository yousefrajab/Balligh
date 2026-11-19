/** Domain constants shared by the API and the web app (see docs/SPEC.md). */

export const REPORT_STATUSES = ['NEW', 'UNDER_REVIEW', 'VERIFIED', 'IN_PROGRESS', 'CLOSED', 'REJECTED', 'DUPLICATE'] as const;
export type ReportStatus = (typeof REPORT_STATUSES)[number];

/**
 * The stages a reporter sees — each status in exactly one, so counts never overlap and a number always
 * opens the same reports: waiting for review → being handled (verified, in progress) → resolved; or not
 * accepted (rejected, or merged into another report about the same problem).
 */
export const REPORT_STAGES = {
  waiting: ['NEW', 'UNDER_REVIEW'],
  working: ['VERIFIED', 'IN_PROGRESS'],
  resolved: ['CLOSED'],
  notAccepted: ['REJECTED', 'DUPLICATE'],
} as const satisfies Record<string, readonly ReportStatus[]>;
export type ReportStage = keyof typeof REPORT_STAGES;
export const REPORT_STAGE_KEYS = Object.keys(REPORT_STAGES) as ReportStage[];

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

/**
 * Notification kinds grouped as the user sees them in the profile settings.
 * teamAlerts: urgent reports in the team's areas and reports reopened by their reporter (staff only).
 */
export const NOTIFICATION_GROUPS = ['reportUpdates', 'confirmations', 'messages', 'teamAlerts', 'organization'] as const;
export type NotificationGroup = (typeof NOTIFICATION_GROUPS)[number];
/**
 * Where a notification can arrive:
 *  inApp: the bell in the site · email · push: on the device even with the site closed ·
 *  telegram: a message from the Balligh bot · sms: a text message (important events only).
 */
export const NOTIFICATION_CHANNELS = ['inApp', 'email', 'push', 'telegram', 'sms'] as const;
export type NotificationChannel = (typeof NOTIFICATION_CHANNELS)[number];
export type NotificationPrefs = Record<NotificationGroup, Record<NotificationChannel, boolean>>;

export const DEFAULT_NOTIFICATION_PREFS: NotificationPrefs = {
  reportUpdates: { inApp: true, email: true, push: true, telegram: true, sms: true },
  confirmations: { inApp: true, email: false, push: true, telegram: false, sms: false },
  messages: { inApp: true, email: true, push: true, telegram: true, sms: false },
  teamAlerts: { inApp: true, email: true, push: true, telegram: true, sms: true },
  organization: { inApp: true, email: true, push: true, telegram: true, sms: false },
};

/** Stored preferences (possibly partial or from an older version) merged over the defaults. */
export function resolveNotificationPrefs(stored: unknown): NotificationPrefs {
  const out = structuredClone(DEFAULT_NOTIFICATION_PREFS);
  if (stored && typeof stored === 'object') {
    for (const g of NOTIFICATION_GROUPS) {
      const v = (stored as Record<string, Record<string, unknown> | undefined>)[g];
      if (!v) continue;
      for (const c of NOTIFICATION_CHANNELS) if (typeof v[c] === 'boolean') out[g][c] = v[c] as boolean;
    }
  }
  return out;
}
