import { config } from '../config.ts';

export type Mail = { to: string; subject: string; text: string; link?: string };

/** Last messages, kept in memory so development and tests can read the links that would have been emailed. */
export const outbox: Mail[] = [];

/**
 * No SMTP yet: in development and tests the message is logged and kept in `outbox`.
 * A real provider (SMTP / Resend / SendGrid) plugs in here for production.
 */
export async function sendMail(mail: Mail) {
  outbox.push(mail);
  if (outbox.length > 50) outbox.shift();
  if (config.NODE_ENV !== 'test') {
    console.log(`\n[mail] to=${mail.to} subject="${mail.subject}"\n${mail.link ?? mail.text}\n`);
  }
}
