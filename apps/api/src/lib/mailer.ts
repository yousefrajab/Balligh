import nodemailer, { type Transporter } from 'nodemailer';
import { config } from '../config.ts';

export type Mail = { to: string; subject: string; text: string; link?: string };

/** Last messages, kept in memory so development and tests can read the links that would have been emailed. */
export const outbox: Mail[] = [];

let transport: Transporter | null = null;
const smtp = () => (transport ??= nodemailer.createTransport(config.SMTP_URL));

const escape = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** A small right-to-left HTML email with the brand colour and one clear button. */
function html(mail: Mail) {
  const button = mail.link
    ? `<p style="margin:28px 0"><a href="${escape(mail.link)}" style="background:#225f44;color:#fff;text-decoration:none;padding:12px 22px;border-radius:12px;font-weight:700;display:inline-block">افتح الرابط</a></p>
       <p style="color:#6b6b6b;font-size:13px">إن لم يعمل الزر فانسخ هذا الرابط: <br><span dir="ltr" style="word-break:break-all">${escape(mail.link)}</span></p>`
    : '';
  return `<!doctype html><html lang="ar" dir="rtl"><body style="margin:0;background:#f3f1ea;font-family:Tahoma,Segoe UI,Arial,sans-serif">
  <div style="max-width:560px;margin:24px auto;background:#fffefb;border-radius:16px;padding:28px;border:1px solid #e4e0d4">
    <p style="font-size:22px;font-weight:700;color:#1c4f39;margin:0 0 16px">بلّغ</p>
    <p style="font-size:16px;line-height:1.8;color:#1f1f1f;margin:0">${escape(mail.text)}</p>
    ${button}
    <p style="color:#8a8a8a;font-size:12px;margin-top:28px">وصلتك هذه الرسالة من منصة بلّغ. يمكنك ضبط ما يصلك بالبريد من صفحة الملف الشخصي.</p>
  </div></body></html>`;
}

/**
 * Sends an email through SMTP when SMTP_URL is set (any provider: Brevo, Mailgun, Gmail app password…).
 * Without it (development, tests) the message is logged and kept in `outbox`. Never throws: a failed
 * email must not fail the action that sent it, nor reveal anything (e.g. whether an account exists).
 */
export async function sendMail(mail: Mail) {
  outbox.push(mail);
  if (outbox.length > 50) outbox.shift();
  if (config.NODE_ENV === 'test') return;
  if (!config.SMTP_URL) {
    console.log(`\n[mail] to=${mail.to} subject="${mail.subject}"\n${mail.link ?? mail.text}\n`);
    return;
  }
  try {
    await smtp().sendMail({
      from: config.MAIL_FROM,
      to: mail.to,
      subject: mail.subject,
      text: mail.link ? `${mail.text}\n\n${mail.link}` : mail.text,
      html: html(mail),
    });
  } catch (err) {
    console.error('mail failed', mail.to, (err as Error).message);
  }
}
