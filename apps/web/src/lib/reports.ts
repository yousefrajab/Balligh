/** Report types and display helpers shared by the report pages. */
import type { PriorityLevel, ReportStatus, Severity } from '@balligh/shared';
import { LOCALE, tr } from '../i18n';

export type Category = { id: number; code: string; nameAr: string; nameEn: string; color: string; icon: string; descriptionAr?: string | null };
export type ReportImage = { url: string; thumbUrl: string; width: number; height: number };
export type ResolutionCheck = { samePlace: boolean; resolved: boolean; confidence: number; containsPeople: boolean; note: string; model: string; at: string };
export type Feedback = { resolved: boolean; rating: number | null; comment: string | null; createdAt: string };
/** How a report ended: "after" photos, the AI's before/after check, and the reporter's answers. */
export type Resolution = {
  afterImages: (ReportImage & { id: number })[];
  resolutionCheck: ResolutionCheck | null;
  reopenCount: number;
  feedback: Feedback[];
  canGiveFeedback: boolean;
};

export type Report = {
  id: number;
  reference: string;
  status: ReportStatus;
  description: string;
  descriptionOrigin?: 'USER' | 'VOICE' | 'AI_DRAFT' | 'AI_EDITED';
  summary: string | null;
  category: Category | null;
  severity: Severity | null;
  priorityScore: number;
  priorityLevel: PriorityLevel;
  aiStatus: 'PENDING' | 'DONE' | 'FAILED';
  latitude: number;
  longitude: number;
  accuracyMeters: number | null;
  area: { id: number; name: string; type: string } | null;
  confirmationsCount: number;
  duplicateOfId: number | null;
  closeReason: string | null;
  observedAt: string;
  createdAt: string;
  updatedAt: string;
  images: ReportImage[];
} & Resolution;

export type PublicReport = Pick<Report, 'reference' | 'status' | 'summary' | 'category' | 'severity' | 'latitude' | 'longitude' | 'area' | 'confirmationsCount' | 'observedAt' | 'createdAt' | 'images' | 'afterImages' | 'resolutionCheck' | 'feedback'>;

export type Analysis = {
  status: 'PENDING' | 'DONE' | 'FAILED';
  model: string;
  /** A person should check this suggestion; reviewReasons says why. */
  needsHumanReview?: boolean;
  reviewReasons?: string[] | null;
  categoryCode: string | null;
  confidence: number | null;
  severity: Severity | null;
  summary: string | null;
  hazards: string[] | null;
  keywords: string[] | null;
  imageTextConsistent: boolean | null;
  latencyMs: number | null;
  createdAt: string;
};

export type HistoryEntry = { fromStatus: ReportStatus | null; toStatus: ReportStatus; reason: string | null; createdAt: string; by: string | null };

export type NearbyReport = {
  id: number; reference: string; status: ReportStatus; summary: string; category: Category | null;
  distanceMeters: number; createdAt: string; confirmationsCount: number; thumbUrl: string | null; mine: boolean;
};

/** One colour per status for charts (the same hues as the badges, solid). */
export const STATUS_HEX: Record<ReportStatus, string> = {
  NEW: '#0ea5e9', UNDER_REVIEW: '#f59e0b', VERIFIED: '#10b981', IN_PROGRESS: '#0d9488', CLOSED: '#64748b', REJECTED: '#ef4444', DUPLICATE: '#8b5cf6',
};

export const STATUS_STYLE: Record<ReportStatus, string> = {
  NEW: 'bg-sky-100 text-sky-800 dark:bg-sky-950/60 dark:text-sky-200',
  UNDER_REVIEW: 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-200',
  VERIFIED: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-200',
  IN_PROGRESS: 'bg-teal-100 text-teal-800 dark:bg-teal-950/60 dark:text-teal-200',
  CLOSED: 'bg-slate-200 text-slate-800 dark:bg-slate-800 dark:text-slate-200',
  REJECTED: 'bg-red-100 text-red-800 dark:bg-red-950/60 dark:text-red-200',
  DUPLICATE: 'bg-violet-100 text-violet-800 dark:bg-violet-950/60 dark:text-violet-200',
};

export const SEVERITY_STYLE: Record<Severity, string> = {
  LOW: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200',
  MEDIUM: 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-200',
  HIGH: 'bg-orange-100 text-orange-800 dark:bg-orange-950/60 dark:text-orange-200',
  CRITICAL: 'bg-red-100 text-red-800 dark:bg-red-950/60 dark:text-red-200',
};

export const PRIORITY_COLOR: Record<PriorityLevel, string> = {
  LOW: '#64748b', MEDIUM: '#d97706', HIGH: '#ea580c', URGENT: '#dc2626',
};

/** Default map view: Gaza Strip. */
export const DEFAULT_CENTER: [number, number] = [31.45, 34.4];
export const DEFAULT_ZOOM = 11;

/** "منذ 3 ساعات" style relative time in Arabic. */
const rtf = new Intl.RelativeTimeFormat(LOCALE, { numeric: 'auto' });
export function timeAgo(date: string | Date) {
  const seconds = (new Date(date).getTime() - Date.now()) / 1000;
  const units: [Intl.RelativeTimeFormatUnit, number][] = [['year', 31536000], ['month', 2592000], ['week', 604800], ['day', 86400], ['hour', 3600], ['minute', 60]];
  for (const [unit, s] of units) if (Math.abs(seconds) >= s) return rtf.format(Math.round(seconds / s), unit);
  return rtf.format(Math.round(seconds), 'second');
}

/** Great-circle distance in metres (for "how far is this from me"). */
export function distanceMeters(lat1: number, lng1: number, lat2: number, lng2: number) {
  const r = (d: number) => (d * Math.PI) / 180;
  const a = Math.sin(r(lat2 - lat1) / 2) ** 2 + Math.cos(r(lat1)) * Math.cos(r(lat2)) * Math.sin(r(lng2 - lng1) / 2) ** 2;
  return 2 * 6_371_000 * Math.asin(Math.sqrt(a));
}

/** "40 م" / "1.2 كم" */
export function formatDistance(m: number) {
  return m < 1000 ? tr('{0} م', new Intl.NumberFormat(LOCALE).format(Math.round(m / 10) * 10)) : tr('{0} كم', new Intl.NumberFormat(LOCALE, { maximumFractionDigits: 1 }).format(m / 1000));
}
