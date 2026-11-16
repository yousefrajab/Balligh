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
  // "Continue with Google" (free): an OAuth client from Google Cloud Console. Empty = the button is hidden.
  GOOGLE_CLIENT_ID: z.string().optional().default(''),
  GOOGLE_CLIENT_SECRET: z.string().optional().default(''),
  // Telegram bot (free): create it with @BotFather. Empty = the Telegram channel is off.
  TELEGRAM_BOT_TOKEN: z.string().optional().default(''),
  TELEGRAM_BOT_USERNAME: z.string().optional().default(''),
  // Set it in production to receive the bot's messages by webhook; without it the server polls Telegram.
  TELEGRAM_WEBHOOK_SECRET: z.string().optional().default(''),
  // SMS through Twilio. Empty = text messages are only logged (development).
  TWILIO_ACCOUNT_SID: z.string().optional().default(''),
  TWILIO_AUTH_TOKEN: z.string().optional().default(''),
  TWILIO_FROM: z.string().optional().default(''),
  // A safety cap on paid messages per day, whatever happens.
  SMS_DAILY_LIMIT: z.coerce.number().int().min(0).default(200),
});

const parsed = envSchema.safeParse(process.env);
if (!parsed.success) {
  console.error('Invalid environment:', z.prettifyError(parsed.error));
  process.exit(1);
}

export const config = parsed.data;
export const isProduction = config.NODE_ENV === 'production';
