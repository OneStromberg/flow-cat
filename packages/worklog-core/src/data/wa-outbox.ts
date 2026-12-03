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
const OUT_COLS = ['id', 'phone', 'text', 'status', 'error', 'card_id', 'created_at', 'done_at', 'handed_at'];
/** Approved but not handed to the listener in time (listener down, sending off) → not sent at all. */
const EXPIRE_MS = 30 * 60_000;
/** Handed to the listener but no result came back → we can't know if it went out. */
const UNKNOWN_MS = 10 * 60_000;
export interface WaSettled { id: string; phone: string; cardId: string; ok: boolean; error: string }
/** A write failed partway: `settled` holds the rows already settled, so the caller can still report them. */
export class WaSettleError extends Error {
  constructor(cause: unknown, readonly settled: WaSettled[]) { super((cause as Error)?.message ?? String(cause)); }
}
const keepSettled = async (settled: WaSettled[], work: () => Promise<void>) => {
  try { await work(); } catch (e) { throw new WaSettleError(e, settled); }
};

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
  if (!raw.length || raw[0].length < OUT_COLS.length) await gw.writeHeaderRow(OUT_TAB, OUT_COLS);
  const id = randomBytes(6).toString('hex');
  await gw.appendRow(OUT_TAB, [id, normalizePhone(m.phone), m.text, 'pending', '', m.cardId, new Date(nowMs).toISOString(), '', '']);
  return { ok: true, id };
}

type Row = Record<(typeof OUT_COLS)[number], string>;
const asRow = (r: string[]): Row => Object.fromEntries(OUT_COLS.map((k, i) => [k, r[i] ?? ''])) as Row;
const toCells = (o: Row) => OUT_COLS.map((k) => o[k]);

/**
 * Hands the listener what to send now and marks it 'sending', so it is never handed out twice (a listener
 * restart can't resend it). Also settles what went stale: approved > 30 min ago and never handed → 'expired';
 * handed > 10 min ago with no result → 'unknown'. The daily cap counts hand-outs, the last gate before sending.
 */
export async function claimWa(gw: SheetsGateway, nowMs = Date.now(), limit = 5): Promise<{ items: Array<{ id: string; phone: string; text: string }>; settled: WaSettled[] }> {
  const raw = await gw.readTab(OUT_TAB);
  const settled: WaSettled[] = [];
  const now = new Date(nowMs).toISOString();
  const today = todayISO(TZ, new Date(nowMs));
  const fresh: Array<{ i: number; o: Row }> = [];
  let handedToday = 0;
  await keepSettled(settled, async () => { for (let i = 1; i < raw.length; i++) {
    const o = asRow(raw[i]);
    if (o.handed_at && todayISO(TZ, new Date(o.handed_at)) === today) handedToday++;
    const stale = o.status === 'pending' && nowMs - Date.parse(o.created_at) > EXPIRE_MS ? 'expired'
      : o.status === 'sending' && nowMs - Date.parse(o.handed_at) > UNKNOWN_MS ? 'unknown' : '';
    if (stale) {
      await gw.updateRow(OUT_TAB, i + 1, toCells({ ...o, text: '', status: 'failed', error: stale, done_at: now }));
      settled.push({ id: o.id, phone: o.phone, cardId: o.card_id, ok: false, error: stale });
    } else if (o.status === 'pending' && o.text) fresh.push({ i, o });
  } });
  if (!(await getWaSend(gw)).on) return { items: [], settled };
  const take = fresh.sort((a, b) => a.o.created_at.localeCompare(b.o.created_at)).slice(0, Math.max(0, Math.min(limit, WA_DAILY_CAP - handedToday)));
  for (const { i, o } of take) await gw.updateRow(OUT_TAB, i + 1, toCells({ ...o, status: 'sending', handed_at: now }));
  return { items: take.map(({ o }) => ({ id: o.id, phone: o.phone, text: o.text })), settled };
}

/** Listener results: 'ok' → sent, anything else → failed with that reason. Text is blanked; settled ids are ignored. */
export async function settleWa(gw: SheetsGateway, results: Record<string, string>, nowMs = Date.now()): Promise<WaSettled[]> {
  const raw = await gw.readTab(OUT_TAB);
  const out: WaSettled[] = [];
  await keepSettled(out, async () => { for (let i = 1; i < raw.length; i++) {
    const o = asRow(raw[i]);
    const r = results[o.id];
    if (r === undefined || (o.status !== 'pending' && o.status !== 'sending')) continue;
    const ok = r === 'ok';
    const error = ok ? '' : String(r).slice(0, 200);
    await gw.updateRow(OUT_TAB, i + 1, toCells({ ...o, text: '', status: ok ? 'sent' : 'failed', error, done_at: new Date(nowMs).toISOString() }));
    out.push({ id: o.id, phone: o.phone, cardId: o.card_id, ok, error });
  } });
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
