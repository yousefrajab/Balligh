import { z } from 'zod';
import { AREA_TYPES, LIMITS, ORG_ROLES, ORG_TYPES } from './constants';

/** Input validation shared by the web forms and the API. Messages are translation keys. */

export const registerSchema = z.object({
  name: z.string().trim().min(2, 'validation.nameMin').max(80, 'validation.nameMax'),
  email: z.email('validation.email').toLowerCase(),
  phone: z.string().trim().max(20).optional().or(z.literal('')),
  password: z
    .string()
    .min(8, 'validation.passwordMin')
    .max(72, 'validation.passwordMax')
    .regex(/[A-Za-z]/, 'validation.passwordLetter')
    .regex(/\d/, 'validation.passwordDigit'),
});
export type RegisterInput = z.infer<typeof registerSchema>;

export const loginSchema = z.object({
  email: z.email('validation.email').toLowerCase(),
  password: z.string().min(1, 'validation.required'),
  remember: z.boolean().optional(),
});
export type LoginInput = z.infer<typeof loginSchema>;

export const passwordSchema = registerSchema.shape.password;

export const forgotPasswordSchema = z.object({ email: z.email('validation.email').toLowerCase() });

export const resetPasswordSchema = z.object({
  token: z.string().min(20),
  password: passwordSchema,
});

export const tokenSchema = z.object({ token: z.string().min(20) });

export const updateProfileSchema = z.object({
  name: registerSchema.shape.name,
  phone: registerSchema.shape.phone,
  locale: z.enum(['ar', 'en']).optional(),
});

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, 'validation.required'),
  newPassword: passwordSchema,
});

/** Changing the account email: the new address, and the current password to prove it is the owner. */
export const changeEmailSchema = z.object({
  newEmail: z.email('validation.email').toLowerCase().max(191),
  password: z.string().min(1, 'validation.required'),
});

/** A first password for an account created with Google. */
export const setPasswordSchema = z.object({ newPassword: passwordSchema });

export const contactSchema = z.object({
  name: z.string().trim().min(2, 'validation.nameMin').max(80),
  email: z.email('validation.email'),
  subject: z.string().trim().min(3, 'validation.required').max(150),
  body: z.string().trim().min(10, 'validation.messageMin').max(4000),
});
export type ContactInput = z.infer<typeof contactSchema>;

export const locationSchema = z.object({
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  accuracy: z.number().min(0).max(100000).optional(),
});

/** Text fields of a new report (images travel as multipart files). */
export const createReportSchema = z
  .object({
    description: z
      .string()
      .trim()
      .min(LIMITS.descriptionMin, 'validation.descriptionMin')
      .max(LIMITS.descriptionMax, 'validation.descriptionMax'),
    // "Not in the future" is checked when the input is parsed (a fixed max date would freeze at start-up).
    // Five minutes of slack covers phone clocks that run slightly ahead.
    observedAt: z.coerce.date().refine((d) => d.getTime() <= Date.now() + 5 * 60_000, 'validation.futureDate').optional(),
    categoryCode: z.string().max(40).optional(),
    /** USER, or the AI draft accepted as-is (AI_DRAFT) or edited (AI_EDITED). */
    descriptionOrigin: z.enum(['USER', 'VOICE', 'AI_DRAFT', 'AI_EDITED']).optional(),
  })
  .extend(locationSchema.shape);
export type CreateReportInput = z.infer<typeof createReportSchema>;

// ───────────────────────── Organizations & areas (phase 4) ─────────────────────────

const optionalText = (max: number) => z.string().trim().max(max).optional().nullable().transform((v) => v || null);

export const organizationSchema = z.object({
  name: z.string().trim().min(3, 'validation.nameMin').max(120, 'validation.nameMax'),
  type: z.enum(ORG_TYPES),
  description: optionalText(2000),
  email: z.email('validation.email').max(191).optional().nullable().or(z.literal('')).transform((v) => v || null),
  phone: optionalText(20),
  website: z.url('validation.url').max(191).optional().nullable().or(z.literal('')).transform((v) => v || null),
  isPublic: z.boolean().default(true),
});
export type OrganizationInput = z.infer<typeof organizationSchema>;

export const inviteSchema = z.object({
  email: z.email('validation.email').max(191).toLowerCase(),
  role: z.enum(ORG_ROLES).default('REVIEWER'),
});
export type InviteInput = z.infer<typeof inviteSchema>;

/** A GeoJSON polygon drawn on the map: one closed ring of [lng, lat] points. */
export const polygonSchema = z.object({
  type: z.literal('Polygon'),
  coordinates: z
    .array(z.array(z.tuple([z.number().min(-180).max(180), z.number().min(-90).max(90)])).min(4, 'validation.polygonPoints').max(500))
    .length(1, 'validation.polygonPoints'),
}).refine((p) => {
  const ring = p.coordinates[0];
  const [a, b] = [ring[0], ring[ring.length - 1]];
  return a[0] === b[0] && a[1] === b[1];
}, 'validation.polygonClosed');

export const areaSchema = z.object({
  name: z.string().trim().min(2, 'validation.nameMin').max(120, 'validation.nameMax'),
  type: z.enum(AREA_TYPES),
  polygon: polygonSchema,
  /** Only system admins may choose (or clear) the organization. */
  organizationId: z.number().int().positive().nullable().optional(),
});
export type AreaInput = z.infer<typeof areaSchema>;

export const categorySchema = z.object({
  code: z.string().trim().toUpperCase().regex(/^[A-Z][A-Z0-9_]{1,39}$/, 'validation.code'),
  nameAr: z.string().trim().min(2, 'validation.nameMin').max(80, 'validation.nameMax'),
  nameEn: z.string().trim().min(2, 'validation.nameMin').max(80, 'validation.nameMax'),
  descriptionAr: optionalText(1000),
  icon: z.string().trim().regex(/^[a-z0-9-]{2,40}$/, 'validation.icon').default('circle-help'),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/, 'validation.color'),
  severityWeight: z.number().min(0).max(1),
  sortOrder: z.number().int().min(0).max(999).default(0),
  isActive: z.boolean().default(true),
});
export type CategoryInput = z.infer<typeof categorySchema>;

// Channels added later default to on (each only reaches people who connected it), so older clients still validate.
const channelPrefs = z.object({
  inApp: z.boolean(), email: z.boolean(), push: z.boolean().default(true), telegram: z.boolean().default(true), sms: z.boolean().default(false),
});
export const notificationPrefsSchema = z.object({
  reportUpdates: channelPrefs, confirmations: channelPrefs, messages: channelPrefs, organization: channelPrefs,
  teamAlerts: channelPrefs.default({ inApp: true, email: true, push: true, telegram: true, sms: true }),
});

/** A mobile number in international form: +970 59…, 00970…, or a local 059/056 number (Palestine). */
export const phoneSchema = z.string().trim().transform((v) => {
  let s = v.replace(/[\s\-()]/g, '');
  if (s.startsWith('00')) s = `+${s.slice(2)}`;
  if (/^05\d{8}$/.test(s)) s = `+970${s.slice(1)}`;
  return s;
}).pipe(z.string().regex(/^\+[1-9]\d{7,14}$/, 'validation.phone'));

export const pushSubscriptionSchema = z.object({
  endpoint: z.url().max(700).refine((u) => u.startsWith('https://'), 'validation.invalid'),
  keys: z.object({ p256dh: z.string().min(10).max(200), auth: z.string().min(8).max(100) }),
});

/** Two-step sign-in: a 6-digit code from the app, or a recovery code such as "K7Q2M-XR4TZ". */
export const twoFactorCodeSchema = z.object({
  code: z.string().trim().min(6, 'validation.otp').max(20, 'validation.otp'),
});
export const twoFactorSetupSchema = z.object({ password: z.string().optional() });
export const twoFactorDisableSchema = twoFactorCodeSchema.extend({ password: z.string().optional() });

export const deleteAccountSchema = z.object({
  password: z.string().min(1, 'validation.required'),
});
