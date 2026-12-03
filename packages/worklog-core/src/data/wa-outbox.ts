import { randomBytes } from 'node:crypto';
import { rowsToObjects, type SheetsGateway } from '@scourage/sheets-helper';
import { normalizePhone } from './phone.ts';
import { listWorkers } from './workers.ts';
import { todayISO } from '../time/dates.ts';

/**
 * Messages sent from Roma's WhatsApp by the wa-listener after a manager's ✅. Tab WaOutbox holds the text only
 * until the listener reports back; tab WaSend is Roma's on/off switch (off until he turns it on).
 */
const TZ = 'Asia/Jerusalem';
export const WA_DAILY_CAP = 20;
const SEND_TAB = 'WaSend';
const OUT_TAB = 'WaOutbox';
const OUT_COLS = ['id', 'phone', 'text', 'status', 'error', 'card_id', 'created_at', 'done_at'];

export async function getWaSend(gw: SheetsGateway): Promise<{ on: boolean; by: string; at: string }> {
  const o = rowsToObjects(await gw.readTab(SEND_TAB))[0] ?? {};
  return { on: (o.on ?? '').trim() === 'yes', by: (o.by ?? '').trim(), at: (o.at ?? '').trim() };
}

export async function setWaSend(gw: SheetsGateway, on: boolean, by: string): Promise<void> {
  const raw = await gw.readTab(SEND_TAB);
  const row = [on ? 'yes' : '', by, new Date().toISOString()];
  if (!raw.length) await gw.writeHeaderRow(SEND_TAB, ['on', 'by', 'at']);
  if (raw.length > 1) await gw.updateRow(SEND_TAB, 2, row);
  else await gw.appendRow(SEND_TAB, row);
}

async function outbox(gw: SheetsGateway) {
  return rowsToObjects(await gw.readTab(OUT_TAB));
}

export async function queueWa(
  gw: SheetsGateway, m: { phone: string; text: string; cardId: string }, nowMs = Date.now(),
): Promise<{ ok: true; id: string } | { ok: false; reason: 'off' | 'cap' }> {
  if (!(await getWaSend(gw)).on) return { ok: false, reason: 'off' };
  const today = todayISO(TZ, new Date(nowMs));
  const used = (await outbox(gw)).filter((o) => o.status !== 'failed' && o.created_at && todayISO(TZ, new Date(o.created_at)) === today).length;
  if (used >= WA_DAILY_CAP) return { ok: false, reason: 'cap' };
  const raw = await gw.readTab(OUT_TAB);
  if (!raw.length) await gw.writeHeaderRow(OUT_TAB, OUT_COLS);
  const id = randomBytes(6).toString('hex');
  await gw.appendRow(OUT_TAB, [id, normalizePhone(m.phone), m.text, 'pending', '', m.cardId, new Date(nowMs).toISOString(), '']);
  return { ok: true, id };
}

/** What the listener should send now; nothing while Roma has sending off. */
export async function pendingWa(gw: SheetsGateway, limit = 5): Promise<Array<{ id: string; phone: string; text: string }>> {
  if (!(await getWaSend(gw)).on) return [];
  return (await outbox(gw)).filter((o) => o.status === 'pending' && o.text)
    .sort((a, b) => a.created_at.localeCompare(b.created_at)).slice(0, limit)
    .map((o) => ({ id: o.id, phone: o.phone, text: o.text }));
}

/** Listener results: 'ok' → sent, anything else → failed with that reason. Text is blanked; settled ids are ignored. */
export async function settleWa(
  gw: SheetsGateway, results: Record<string, string>, nowMs = Date.now(),
): Promise<Array<{ id: string; phone: string; cardId: string; ok: boolean; error: string }>> {
  const raw = await gw.readTab(OUT_TAB);
  const out = [];
  for (let i = 1; i < raw.length; i++) {
    const [id, phone, , status, , cardId, createdAt] = raw[i];
    const r = results[id];
    if (r === undefined || status !== 'pending') continue;
    const ok = r === 'ok';
    const error = ok ? '' : String(r).slice(0, 200);
    await gw.updateRow(OUT_TAB, i + 1, [id, phone, '', ok ? 'sent' : 'failed', error, cardId, createdAt, new Date(nowMs).toISOString()]);
    out.push({ id, phone, cardId, ok, error });
  }
  return out;
}

const WEEK = 7 * 86400_000;

/** Active workers whose WhatsApp presence is unknown (first) or older than a week. */
export async function waChecksDue(gw: SheetsGateway, nowMs: number, limit = 20): Promise<string[]> {
  const active = new Set((await listWorkers(gw)).filter((w) => w.active).map((w) => w.phone));
  const rows = rowsToObjects(await gw.readTab('Workers'))
    .map((o) => ({ phone: normalizePhone(o.phone ?? ''), at: (o.wa_checked_at ?? '').trim() }))
    .filter((o) => active.has(o.phone) && (!o.at || nowMs - Date.parse(o.at) > WEEK));
  return rows.sort((a, b) => (a.at || '').localeCompare(b.at || '')).slice(0, limit).map((o) => o.phone);
}
