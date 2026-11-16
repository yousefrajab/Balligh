/**
 * The Balligh Telegram bot: free, instant messages on the phone, with a button to open the report.
 *
 * Linking: the profile asks for a one-time link (t.me/<bot>?start=<token>); pressing Start in Telegram
 * sends that token to the bot, which stores the chat on the account. No phone number is shared.
 * The bot also answers a few commands: /reports (my latest reports), /stop (unlink), /help.
 *
 * Updates arrive by webhook in production (TELEGRAM_WEBHOOK_SECRET set, public HTTPS) or by long
 * polling otherwise, so it also works on a laptop.
 */
import { config } from '../config.ts';
import { prisma } from '../db.ts';
import { createOneTimeToken, sha256 } from '../lib/auth.ts';
import type { DeliveryResult } from '../lib/mailer.ts';
import { STATUS_AR, type Composed } from './messages.ts';

export const telegramEnabled = () => Boolean(config.TELEGRAM_BOT_TOKEN && config.TELEGRAM_BOT_USERNAME);
/** Messages "sent" in tests and when no bot is configured. */
export const telegramOutbox: { chatId: string; text: string; button?: string }[] = [];

const LINK_MINUTES = 15;
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

async function api<T = unknown>(method: string, body: Record<string, unknown>, timeoutMs = 10_000): Promise<T> {
  const res = await fetch(`https://api.telegram.org/bot${config.TELEGRAM_BOT_TOKEN}/${method}`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(timeoutMs),
  });
  const json = (await res.json().catch(() => ({}))) as { ok?: boolean; result?: T; description?: string; error_code?: number };
  if (!json.ok) throw Object.assign(new Error(json.description ?? `Telegram ${res.status}`), { code: json.error_code ?? res.status });
  return json.result as T;
}

/** Telegram refuses buttons to addresses it cannot open (localhost, private networks). */
function publicUrl(url: string) {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && !/^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)|\.local$|\.test$/.test(u.hostname);
  } catch { return false; }
}

export function renderTelegram(c: Composed) {
  const parts = [`${c.emoji} <b>${esc(c.title)}</b>`, c.lines.map(esc).join('\n\n')];
  if (c.facts.length) parts.push(c.facts.map(([k, v]) => `▫️ ${esc(k)}: <b>${esc(v)}</b>`).join('\n'));
  const button = publicUrl(c.link) ? { inline_keyboard: [[{ text: `${c.linkLabel} ←`, url: c.link }]] } : undefined;
  if (!button) parts.push(`🔗 ${esc(c.link)}`);
  return { text: parts.join('\n\n'), reply_markup: button };
}

async function say(chatId: string, text: string, extra: Record<string, unknown> = {}) {
  if (config.NODE_ENV === 'test' || !telegramEnabled()) { telegramOutbox.push({ chatId, text }); return; }
  await api('sendMessage', { chat_id: chatId, text, parse_mode: 'HTML', disable_web_page_preview: true, ...extra });
}

/** Delivers a notification. A user who blocked the bot is unlinked, so we stop trying. */
export async function sendTelegram(chatId: string, c: Composed): Promise<DeliveryResult> {
  const { text, reply_markup } = renderTelegram(c);
  if (config.NODE_ENV === 'test' || !telegramEnabled()) {
    telegramOutbox.push({ chatId, text, button: reply_markup?.inline_keyboard[0][0].url });
    if (telegramOutbox.length > 50) telegramOutbox.shift();
    if (config.NODE_ENV !== 'test') console.log(`\n[telegram] chat=${chatId}\n${text}\n`);
    return { status: 'LOGGED' };
  }
  try {
    await api('sendMessage', { chat_id: chatId, text, parse_mode: 'HTML', disable_web_page_preview: true, ...(reply_markup ? { reply_markup } : {}) });
    return { status: 'SENT' };
  } catch (err) {
    const code = (err as { code?: number }).code;
    if (code === 403) await prisma.user.updateMany({ where: { telegramChatId: chatId }, data: { telegramChatId: null, telegramLinkedAt: null } });
    return { status: 'FAILED', error: (err as Error).message.slice(0, 250) };
  }
}

/** A one-time "open the bot" link that ties this account to the Telegram chat that presses Start. */
export async function createLinkUrl(userId: number) {
  const { token, tokenHash } = createOneTimeToken();
  // Telegram start payloads: 1-64 characters of A-Z a-z 0-9 _ -
  const payload = token.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 48);
  await prisma.userToken.deleteMany({ where: { userId, type: 'TELEGRAM_LINK', usedAt: null } });
  await prisma.userToken.create({ data: { userId, type: 'TELEGRAM_LINK', tokenHash: payload === token ? tokenHash : sha256(payload), expiresAt: new Date(Date.now() + LINK_MINUTES * 60_000) } });
  return { url: `https://t.me/${config.TELEGRAM_BOT_USERNAME}?start=${payload}`, payload, expiresInMinutes: LINK_MINUTES };
}

type Update = { update_id: number; message?: { text?: string; chat: { id: number; type: string }; from?: { first_name?: string } } };

const HELP = [
  'أنا بوت <b>بلّغ</b> 👋 أرسل لك كل جديد عن بلاغاتك: التوثيق، وبدء العمل، والحل.',
  '',
  '/reports — آخر بلاغاتك وحالاتها',
  '/stop — إيقاف الرسائل وفصل الحساب',
  '/help — هذه المساعدة',
].join('\n');

/** Answers one message sent to the bot. */
export async function handleUpdate(update: Update) {
  const msg = update.message;
  if (!msg?.text || msg.chat.type !== 'private') return;
  const chatId = String(msg.chat.id);
  const [command, payload] = msg.text.trim().split(/\s+/, 2);
  const user = await prisma.user.findUnique({ where: { telegramChatId: chatId }, select: { id: true, name: true } });

  if (command === '/start' && payload) {
    const record = await prisma.userToken.findUnique({ where: { tokenHash: sha256(payload) }, include: { user: { select: { id: true, name: true, status: true } } } });
    if (!record || record.type !== 'TELEGRAM_LINK' || record.usedAt || record.expiresAt < new Date() || record.user.status !== 'ACTIVE') {
      await say(chatId, 'انتهت صلاحية رابط الربط أو استُخدم من قبل. افتح ملفك الشخصي في بلّغ واضغط «ربط تيليجرام» من جديد.');
      return;
    }
    await prisma.$transaction([
      prisma.user.updateMany({ where: { telegramChatId: chatId, NOT: { id: record.userId } }, data: { telegramChatId: null, telegramLinkedAt: null } }),
      prisma.user.update({ where: { id: record.userId }, data: { telegramChatId: chatId, telegramLinkedAt: new Date() } }),
      prisma.userToken.update({ where: { id: record.id }, data: { usedAt: new Date() } }),
    ]);
    await say(chatId, `✅ <b>تم ربط حسابك يا ${esc(record.user.name)}!</b>\n\nمن الآن تصلك هنا تحديثات بلاغاتك فور حدوثها. تستطيع اختيار ما يصلك من صفحة الإشعارات في ملفك الشخصي.\n\n${HELP}`);
    return;
  }
  if (command === '/stop') {
    if (user) await prisma.user.update({ where: { id: user.id }, data: { telegramChatId: null, telegramLinkedAt: null } });
    await say(chatId, user ? '🔕 فُصل حسابك ولن تصلك رسائل هنا. تستطيع الربط من جديد من ملفك الشخصي في أي وقت.' : 'هذه المحادثة غير مرتبطة بأي حساب.');
    return;
  }
  if (!user) {
    await say(chatId, `مرحباً${msg.from?.first_name ? ` ${esc(msg.from.first_name)}` : ''}! 👋\n\nلتصلك تحديثات بلاغاتك هنا: افتح <b>ملفك الشخصي</b> في بلّغ ← الإشعارات ← <b>ربط تيليجرام</b>.`);
    return;
  }
  if (command === '/reports' || command === 'بلاغاتي') {
    const reports = await prisma.report.findMany({
      where: { authorId: user.id }, orderBy: { createdAt: 'desc' }, take: 5,
      select: { reference: true, status: true, category: { select: { nameAr: true } } },
    });
    await say(chatId, reports.length
      ? `📋 <b>آخر بلاغاتك</b>\n\n${reports.map((r) => `• <b>${esc(r.reference)}</b> — ${esc(r.category?.nameAr ?? 'بانتظار التصنيف')}\n   الحالة: ${STATUS_AR[r.status] ?? r.status}`).join('\n\n')}`
      : 'لم ترسل أي بلاغ بعد. حين ترى مشكلة في حيّك، صوّرها وأرسلها من بلّغ.');
    return;
  }
  await say(chatId, HELP);
}

// ───────── Receiving updates ─────────

let polling = false;

/** Long polling (development, or a server without public HTTPS). */
export async function startTelegram() {
  if (!telegramEnabled() || config.NODE_ENV === 'test') return;
  try {
    await api('setMyCommands', { commands: [
      { command: 'reports', description: 'آخر بلاغاتي وحالاتها' },
      { command: 'stop', description: 'إيقاف الرسائل وفصل الحساب' },
      { command: 'help', description: 'المساعدة' },
    ] });
    if (config.TELEGRAM_WEBHOOK_SECRET) {
      await api('setWebhook', { url: `${config.WEB_ORIGIN}/api/v1/telegram/webhook`, secret_token: config.TELEGRAM_WEBHOOK_SECRET, allowed_updates: ['message'] });
      console.log('Telegram bot: webhook registered');
      return;
    }
    await api('deleteWebhook', {});
  } catch (err) {
    console.error('Telegram bot: setup failed', (err as Error).message);
    return;
  }
  polling = true;
  console.log(`Telegram bot @${config.TELEGRAM_BOT_USERNAME}: listening (polling)`);
  let offset = 0;
  while (polling) {
    try {
      const updates = await api<Update[]>('getUpdates', { offset, timeout: 25, allowed_updates: ['message'] }, 35_000);
      for (const u of updates) {
        offset = u.update_id + 1;
        await handleUpdate(u).catch((err) => console.error('Telegram update failed', err));
      }
    } catch (err) {
      if (!polling) break;
      console.error('Telegram polling', (err as Error).message);
      await new Promise((r) => setTimeout(r, 5000));
    }
  }
}

export function stopTelegram() { polling = false; }
