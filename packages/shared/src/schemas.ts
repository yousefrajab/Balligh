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
    observedAt: z.coerce.date().max(new Date(Date.now() + 60_000), 'validation.futureDate').optional(),
    categoryCode: z.string().max(40).optional(),
  })
  .extend(locationSchema.shape);
export type CreateReportInput = z.infer<typeof createReportSchema>;
