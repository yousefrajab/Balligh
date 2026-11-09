import { z } from 'zod';

/** Environment, validated once at start-up so a missing setting fails loudly instead of at first use. */
const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  WEB_ORIGIN: z.string().default('http://localhost:5173'),
  DATABASE_URL: z.string().min(1),
  JWT_SECRET: z.string().min(32, 'JWT_SECRET must be at least 32 characters'),
  GEMINI_API_KEY: z.string().optional().default(''),
  GEMINI_MODEL: z.string().default('gemini-3.5-flash'),
  AI_MODE: z.enum(['live', 'mock']).default('mock'),
  UPLOAD_DIR: z.string().default('uploads'),
  // Production: the built web app (apps/web/dist). When set, this server delivers the site too, so the
  // site and the API share one address (no cross-site cookies, one HTTPS certificate).
  STATIC_DIR: z.string().optional().default(''),
  // Email: an SMTP URL such as smtps://user:password@smtp-relay.brevo.com:465. Empty = emails are only logged.
  SMTP_URL: z.string().optional().default(''),
  MAIL_FROM: z.string().default('بلّغ <no-reply@balligh.local>'),
  // Web Push (notifications on the device while the site is closed). Empty = push switched off.
  // Generate once: npx web-push generate-vapid-keys
  VAPID_PUBLIC_KEY: z.string().optional().default(''),
  VAPID_PRIVATE_KEY: z.string().optional().default(''),
  VAPID_SUBJECT: z.string().default('mailto:admin@balligh.test'),
});

const parsed = envSchema.safeParse(process.env);
if (!parsed.success) {
  console.error('Invalid environment:', z.prettifyError(parsed.error));
  process.exit(1);
}

export const config = parsed.data;
export const isProduction = config.NODE_ENV === 'production';
