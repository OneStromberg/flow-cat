import { rowsToObjects, type SheetsGateway } from '@scourage/sheets-helper';
import { normalizePhone } from './phone.ts';
import { todayISO } from '../time/dates.ts';

/**
 * SMS is used for one thing only: the invitation to the app. Templates per language (tab SmsTemplates),
 * a send log without message text (tab SmsLog), and the limits that keep the Twilio bill small.
 */
export type SmsLang = 'ru' | 'he' | 'en';
const LANGS: SmsLang[] = ['ru', 'he', 'en'];
export const SMS_DAILY_CAP = 30;
export const SMS_PRICE_USD = 0.2575;
const TZ = 'Asia/Jerusalem';

export const DEFAULT_SMS_TEMPLATES: Record<SmsLang, string> = {
  ru: 'Привет, {name}! Рома приглашает тебя в FlowCat — приложение для смен. Открой ссылку: {link}',
  he: 'שלום {name}! רומה מזמין אותך ל-FlowCat — אפליקציית המשמרות. פתח/י את הקישור: {link}',
  en: 'Hi {name}! Roma invites you to FlowCat, the shifts app. Open the link: {link}',
};

const GSM = '@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !"#¤%&\'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà';
const GSM_EXT = '^{}\\[~]|€\f';

/** How many SMS parts Twilio bills for this text. */
export function smsSegments(text: string): number {
  const chars = [...text];
  let units = 0;
  let gsm = true;
  for (const c of chars) {
    if (GSM.includes(c)) units += 1;
    else if (GSM_EXT.includes(c)) units += 2;
    else { gsm = false; break; }
  }
  if (!gsm) {
    const n = [...text].reduce((s, c) => s + (c.codePointAt(0)! > 0xffff ? 2 : 1), 0); // UTF-16 units
    return n <= 70 ? 1 : Math.ceil(n / 67);
  }
  return units <= 160 ? 1 : Math.ceil(units / 153);
}

export function renderSms(tpl: string, v: { name: string; link: string }): string {
  return tpl.replaceAll('{name}', v.name).replaceAll('{link}', v.link);
}

/** '' when the template can be saved, else the reason in Russian. */
export function checkSmsTemplate(text: string): string {
  const t = (text ?? '').trim();
  if (!t.includes('{link}')) return 'В тексте должна быть ссылка: {link}';
  if (t.length > 500) return 'Слишком длинно: не больше 500 символов';
  return '';
}

const TPL_TAB = 'SmsTemplates';
const TPL_COLS = ['lang', 'text', 'updated_by', 'updated_at'];

export async function getSmsTemplates(gw: SheetsGateway): Promise<Record<SmsLang, { text: string; by: string; at: string; isDefault: boolean }>> {
  const rows = rowsToObjects(await gw.readTab(TPL_TAB));
  const out = {} as Record<SmsLang, { text: string; by: string; at: string; isDefault: boolean }>;
  for (const l of LANGS) {
    const r = rows.find((o) => (o.lang ?? '').trim() === l && (o.text ?? '').trim());
    out[l] = r ? { text: r.text.trim(), by: (r.updated_by ?? '').trim(), at: (r.updated_at ?? '').trim(), isDefault: false }
      : { text: DEFAULT_SMS_TEMPLATES[l], by: '', at: '', isDefault: true };
  }
  return out;
}

export async function setSmsTemplate(gw: SheetsGateway, lang: string, text: string, by: string): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!(LANGS as string[]).includes(lang)) return { ok: false, error: 'Язык: ru, he или en' };
  const problem = checkSmsTemplate(text);
  if (problem) return { ok: false, error: problem };
  const raw = await gw.readTab(TPL_TAB);
  if (!raw.length) await gw.writeHeaderRow(TPL_TAB, TPL_COLS);
  const row = [lang, text.trim(), by, new Date().toISOString()];
  const i = raw.findIndex((r, n) => n > 0 && (r[0] ?? '').trim() === lang);
  if (i > 0) await gw.updateRow(TPL_TAB, i + 1, row);
  else await gw.appendRow(TPL_TAB, row);
  return { ok: true };
}

const LOG_TAB = 'SmsLog';
const LOG_COLS = ['at', 'phone', 'kind', 'status', 'segments'];
export type SmsStatus = 'sent' | 'failed' | 'capped' | 'throttled';

/** One line per attempt; never the message text. */
export async function logSms(gw: SheetsGateway, e: { phone: string; kind: 'invite'; status: SmsStatus; segments: number }, nowMs = Date.now()): Promise<void> {
  const raw = await gw.readTab(LOG_TAB);
  if (!raw.length) await gw.writeHeaderRow(LOG_TAB, LOG_COLS);
  await gw.appendRow(LOG_TAB, [new Date(nowMs).toISOString(), normalizePhone(e.phone), e.kind, e.status, String(e.segments)]);
}

async function sentRows(gw: SheetsGateway) {
  return rowsToObjects(await gw.readTab(LOG_TAB)).filter((o) => (o.status ?? '').trim() === 'sent' && o.at);
}

export async function smsSentToday(gw: SheetsGateway, nowMs: number): Promise<{ count: number; segments: number }> {
  const today = todayISO(TZ, new Date(nowMs));
  const rows = (await sentRows(gw)).filter((o) => todayISO(TZ, new Date(o.at)) === today);
  return { count: rows.length, segments: rows.reduce((s, o) => s + (Number(o.segments) || 0), 0) };
}

export async function smsGate(gw: SheetsGateway, phone: string, nowMs: number): Promise<'ok' | 'cap' | 'throttled'> {
  const p = normalizePhone(phone);
  const rows = await sentRows(gw);
  if (rows.some((o) => o.phone === p && nowMs - Date.parse(o.at) < 3600_000)) return 'throttled';
  const today = todayISO(TZ, new Date(nowMs));
  if (rows.filter((o) => todayISO(TZ, new Date(o.at)) === today).length >= SMS_DAILY_CAP) return 'cap';
  return 'ok';
}
