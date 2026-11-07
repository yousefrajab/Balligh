import { z } from 'zod';
import { LIMITS } from './constants';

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
  })
  .extend(locationSchema.shape);
export type CreateReportInput = z.infer<typeof createReportSchema>;
