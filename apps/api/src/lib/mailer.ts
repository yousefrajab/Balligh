import nodemailer, { type Transporter } from 'nodemailer';
import { config } from '../config.ts';
import type { Composed } from '../services/messages.ts';

/** `composed`: a notification (rich card); without it, a simple message (verification, password reset…). */
export type Mail = { to: string; subject: string; text: string; link?: string; composed?: Composed };
export type DeliveryResult = { status: 'SENT' | 'LOGGED' | 'FAILED'; error?: string };

/** Last messages, kept in memory so development and tests can read the links that would have been emailed. */
export const outbox: Mail[] = [];

let transport: Transporter | null = null;
/**
 * One pooled connection kept open and reused: Gmail answers in a second instead of a new login per
 * email (many logins in a row are what makes it slow down or refuse). Short timeouts, so a stalled
 * connection fails and is retried instead of holding a notification for minutes. Settings already in
 * SMTP_URL win.
 */
export function smtpOptions(url: string) {
  const u = new URL(url);
  const defaults = { pool: 'true', maxConnections: '2', connectionTimeout: '15000', greetingTimeout: '15000', socketTimeout: '30000' };
  for (const [k, v] of Object.entries(defaults)) if (!u.searchParams.has(k)) u.searchParams.set(k, v);
  return u.toString();
}
const smtp = () => (transport ??= nodemailer.createTransport(smtpOptions(config.SMTP_URL)));

const escape = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** A small right-to-left HTML email with the brand colour and one clear button (exported for previews). */
export function html(mail: Mail) {
  if (mail.composed) return richHtml(mail.composed);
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

const TONE: Record<Composed['tone'], { main: string; soft: string }> = {
  brand: { main: '#1c4f39', soft: '#eef5f0' }, success: { main: '#16804c', soft: '#e8f6ee' }, info: { main: '#2a78d6', soft: '#eaf2fc' },
  warning: { main: '#b45309', soft: '#fdf3e4' }, danger: { main: '#b91c1c', soft: '#fdecec' },
};

/**
 * The notification card: brand header, a coloured band for the kind of news (resolved, urgent…), the
 * story in two or three sentences, the key facts, one button. Tables and inline styles only, so Gmail,
 * Outlook and phone mail apps all show it the same, right to left.
 */
function richHtml(c: Composed) {
  const t = TONE[c.tone];
  const facts = c.facts.length
    ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:18px 0 6px;background:#f7f5ef;border-radius:12px">
        ${c.facts.map(([k, v], i) => `<tr><td style="padding:10px 16px;color:#6b6b6b;font-size:13px;${i ? 'border-top:1px solid #ebe7dd;' : ''}width:38%">${escape(k)}</td>
          <td style="padding:10px 16px;color:#1f2a24;font-size:14px;font-weight:700;${i ? 'border-top:1px solid #ebe7dd;' : ''}">${escape(v)}</td></tr>`).join('')}
      </table>`
    : '';
  return `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escape(c.subject)}</title></head>
<body style="margin:0;padding:0;background:#f3f1ea;font-family:Tahoma,'Segoe UI',Arial,sans-serif">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f3f1ea"><tr><td align="center" style="padding:24px 12px">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:580px;background:#ffffff;border-radius:18px;overflow:hidden;border:1px solid #e4e0d4" dir="rtl">
    <tr><td style="background:#1c4f39;padding:18px 26px">
      <span style="font-size:22px;font-weight:700;color:#ffffff">بلّغ</span>
      <span style="font-size:12px;color:#cfe3d7;padding-right:10px">مشكلات الأحياء ومواقع النزوح، من البلاغ حتى الحل</span>
    </td></tr>
    <tr><td style="background:${t.main};height:5px;line-height:5px;font-size:0">&nbsp;</td></tr>
    <tr><td style="padding:28px 26px 8px">
      <table role="presentation" cellpadding="0" cellspacing="0"><tr>
        <td style="width:52px;height:52px;background:${t.soft};border-radius:26px;text-align:center;font-size:26px;line-height:52px">${c.emoji}</td>
        <td style="padding-right:14px"><p style="margin:0;font-size:21px;font-weight:700;color:${t.main};line-height:1.5">${escape(c.title)}</p></td>
      </tr></table>
      ${c.lines.map((l) => `<p style="margin:14px 0 0;font-size:15.5px;line-height:1.9;color:#26302b">${escape(l)}</p>`).join('')}
      ${facts}
      <table role="presentation" cellpadding="0" cellspacing="0" style="margin:22px 0 8px"><tr><td style="background:${t.main};border-radius:12px">
        <a href="${escape(c.link)}" style="display:inline-block;padding:13px 26px;color:#ffffff;font-size:15px;font-weight:700;text-decoration:none">${escape(c.linkLabel)} ←</a>
      </td></tr></table>
      <p style="margin:10px 0 0;color:#8a8a8a;font-size:12px">إن لم يعمل الزر: <span dir="ltr" style="word-break:break-all">${escape(c.link)}</span></p>
    </td></tr>
    <tr><td style="padding:18px 26px 24px;border-top:1px solid #efece4;color:#8a8a8a;font-size:12px;line-height:1.8">
      وصلتك هذه الرسالة لأنك تستخدم منصة بلّغ. اختر ما يصلك ومن أي قناة (البريد، تيليجرام، الرسائل القصيرة) من
      <a href="${escape(config.WEB_ORIGIN)}/app/profile" style="color:#1c4f39">إعدادات الإشعارات</a>.
    </td></tr>
  </table>
</td></tr></table></body></html>`;
}

/**
 * Sends an email through SMTP when SMTP_URL is set (any provider: Brevo, Mailgun, Gmail app password…).
 * Without it (development, tests) the message is logged and kept in `outbox`. Never throws: a failed
 * email must not fail the action that sent it, nor reveal anything (e.g. whether an account exists).
 */
export async function sendMail(mail: Mail): Promise<DeliveryResult> {
  outbox.push(mail);
  if (outbox.length > 50) outbox.shift();
  if (config.NODE_ENV === 'test') return { status: 'LOGGED' };
  if (!config.SMTP_URL) {
    console.log(`\n[mail] to=${mail.to} subject="${mail.subject}"\n${mail.link ?? mail.text}\n`);
    return { status: 'LOGGED' };
  }
  try {
    await smtp().sendMail({
      from: config.MAIL_FROM,
      to: mail.to,
      subject: mail.composed ? `${mail.composed.emoji} ${mail.subject}` : mail.subject,
      text: mail.link ? `${mail.text}\n\n${mail.link}` : mail.text,
      html: html(mail),
    });
    return { status: 'SENT' };
  } catch (err) {
    console.error('mail failed', mail.to, (err as Error).message);
    return { status: 'FAILED', error: (err as Error).message.slice(0, 250) };
  }
}
