import type { Worker } from '@scourage/worklog-core';
import { chatHeld } from './v2/held';

/** No bot token (local dev): print what would have gone to Telegram, so flows can be checked in the server log. */
function devLog(...parts: unknown[]): void {
  if (process.env.NODE_ENV !== 'production') console.log('[telegram:dev]', ...parts);
}

// Errors raised before the request reached Telegram: safe to retry without sending twice.
const CONNECT_ERRORS = new Set(['UND_ERR_CONNECT_TIMEOUT', 'ECONNREFUSED', 'ENOTFOUND', 'EAI_AGAIN', 'ENETUNREACH', 'EHOSTUNREACH']);

/** POST JSON to the Bot API; one retry after 1.5 s when the connection itself failed (Vercel → Telegram timeouts happen). */
export async function tgPost(url: string, body: unknown, doFetch: typeof fetch = fetch, waitMs = 1500): Promise<Response> {
  const send = () => doFetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  try {
    return await send();
  } catch (err) {
    const code = (err as { cause?: { code?: string } })?.cause?.code ?? '';
    if (!CONNECT_ERRORS.has(code)) throw err;
    await new Promise((r) => setTimeout(r, waitMs));
    return send();
  }
}

export async function sendTelegram(chatId: string, text: string): Promise<void> {
  if (chatHeld(chatId)) return devLog('held (/v2)', chatId, text);
  const token = process.env.TELEGRAM_BOT_TOKEN ?? '';
  if (!token) return devLog('send', chatId, text);
  try {
    for (const part of splitForTelegram(text)) {
      await tgPost(buildSendUrl(token), { chat_id: chatId, text: part });
    }
  } catch (err) { console.error('sendTelegram failed:', err); }
}

/** Telegram rejects messages over 4096 chars: split at line breaks (a single huge line is cut). */
export function splitForTelegram(text: string, max = 4000): string[] {
  const parts: string[] = [];
  let cur = '';
  for (const line of text.split('\n')) {
    for (let l = line; ; l = l.slice(max)) {
      const piece = l.slice(0, max);
      if (cur && cur.length + 1 + piece.length > max) { parts.push(cur); cur = ''; }
      cur = cur ? `${cur}\n${piece}` : piece;
      if (l.length <= max) break;
    }
  }
  if (cur) parts.push(cur);
  return parts.length ? parts : [text];
}

/** Best-effort send to multiple chat IDs; returns count of sends attempted. Never throws. */
export async function sendToChatIds(allChatIds: string[], text: string): Promise<number> {
  const chatIds = allChatIds.filter((id) => !chatHeld(id));
  const token = process.env.TELEGRAM_BOT_TOKEN ?? '';
  if (!token || chatIds.length === 0) return 0;
  const url = buildSendUrl(token);
  for (const chat_id of chatIds) {
    try {
      await tgPost(url, { chat_id, text });
    } catch (err) {
      console.error('sendToChatIds: telegram send failed for', chat_id, err);
    }
  }
  return chatIds.length;
}

/** Admin recipients = workers flagged admin who have linked their Telegram chat. */
export function pickAdminChatIds(workers: Worker[]): string[] {
  return workers
    .filter((w) => w.admin && (w.telegramChatId ?? '').trim() !== '')
    .map((w) => (w.telegramChatId ?? '').trim());
}
export function buildSendUrl(token: string): string {
  return `https://api.telegram.org/bot${token}/sendMessage`;
}
/** Best-effort: never throws; no-op (warn) if no bot token or no linked admin chats. */
export async function notifyAdmins(text: string, chatIds: string[]): Promise<void> {
  if (!process.env.TELEGRAM_BOT_TOKEN || chatIds.length === 0) {
    console.warn('notifyAdmins: no bot token or no linked admin chats; skipping');
    return;
  }
  await sendToChatIds(chatIds, text);
}

/** Send message with inline keyboard markup. Best-effort; never throws. */
export async function sendWithMarkup(chatId: string, text: string, replyMarkup: unknown): Promise<void> {
  if (chatHeld(chatId)) return devLog('held (/v2)', chatId, text);
  const token = process.env.TELEGRAM_BOT_TOKEN ?? '';
  if (!token) return devLog('send+buttons', chatId, text, JSON.stringify(replyMarkup));
  try {
    await tgPost(buildSendUrl(token), { chat_id: chatId, text, reply_markup: replyMarkup });
  } catch (e) {
    console.error('sendWithMarkup failed:', e);
  }
}

/** Best-effort send with markup to multiple chat IDs; returns count of sends attempted. Never throws. */
export async function sendOfferToChatIds(allChatIds: string[], text: string, replyMarkup: unknown): Promise<number> {
  const chatIds = allChatIds.filter((id) => !chatHeld(id));
  const token = process.env.TELEGRAM_BOT_TOKEN ?? '';
  if (!token || chatIds.length === 0) return 0;
  for (const id of chatIds) {
    await sendWithMarkup(id, text, replyMarkup);
  }
  return chatIds.length;
}

/** Replace a sent message's text and drop its buttons (a decided card). Best-effort; never throws. */
export async function finishCard(chatId: string, messageId: number, text: string): Promise<void> {
  const token = process.env.TELEGRAM_BOT_TOKEN ?? '';
  if (!token) return devLog('edit card', chatId, messageId, text);
  try {
    await tgPost(`https://api.telegram.org/bot${token}/editMessageText`, { chat_id: chatId, message_id: messageId, text: text.slice(0, 4096), reply_markup: { inline_keyboard: [] } });
  } catch (e) {
    console.error('finishCard failed:', e);
  }
}

/** Answer a callback query from an inline button tap. Best-effort; never throws. */
export async function answerCallbackQuery(callbackQueryId: string, text: string, showAlert = false): Promise<void> {
  const token = process.env.TELEGRAM_BOT_TOKEN ?? '';
  if (!token) return devLog('button reply', text);
  try {
    await tgPost(`https://api.telegram.org/bot${token}/answerCallbackQuery`, { callback_query_id: callbackQueryId, text, show_alert: showAlert });
  } catch (e) {
    console.error('answerCallbackQuery failed:', e);
  }
}

/** Public site address (Vercel sets VERCEL_PROJECT_PRODUCTION_URL); '' locally. */
export function appUrl(path: string): string {
  const host = process.env.VERCEL_PROJECT_PRODUCTION_URL?.trim();
  return host ? `https://${host}${path.startsWith('/') ? path : `/${path}`}` : '';
}

/** Message to a worker: with a "📱 Открыть FlowCat" button when there is an in-app page to open. */
export async function sendTelegramWithLink(chatId: string, text: string, path?: string): Promise<void> {
  const url = path ? appUrl(path) : '';
  if (!url) return sendTelegram(chatId, text);
  await sendWithMarkup(chatId, text, { inline_keyboard: [[{ text: '📱 Открыть FlowCat', url }]] });
}
