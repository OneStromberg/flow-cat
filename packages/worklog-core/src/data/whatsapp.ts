import { rowsToObjects, type SheetsGateway } from '@scourage/sheets-helper';
import { normalizePhone } from './phone.ts';
import { listWorkers, findWorker } from './workers.ts';
import { updateWorkerCells, createInvite } from './onboarding.ts';

/**
 * WhatsApp listener (Roma's number, read-only): who is listened to lives on the Workers row
 * (wa_listen / wa_matched / wa_listen_by / wa_listen_at); the listener's own state in tab WaStatus.
 * No message content is ever stored here.
 */
/** note = Roma's free text: what exactly we expect from this person on WhatsApp (passed to Hermes). */
export interface WaListened { phone: string; name: string; role: 'worker' | 'manager' | 'admin'; matched: '' | 'yes' | 'no'; by: string; at: string; note: string }

export async function setWaListen(gw: SheetsGateway, phone: string, on: boolean, by: string): Promise<boolean> {
  const w = await findWorker(gw, phone);
  if (!w) return false;
  return updateWorkerCells(gw, w.phone, on
    ? { wa_listen: 'yes', wa_listen_by: by, wa_listen_at: new Date().toISOString() }
    : { wa_listen: '', wa_listen_by: '', wa_listen_at: '' }); // the note stays for next time
}

export async function setWaNote(gw: SheetsGateway, phone: string, note: string): Promise<boolean> {
  const w = await findWorker(gw, phone);
  return w ? updateWorkerCells(gw, w.phone, { wa_note: note.trim().slice(0, 1000) }) : false;
}

export async function listWaListen(gw: SheetsGateway): Promise<WaListened[]> {
  const raw = rowsToObjects(await gw.readTab('Workers'));
  const workers = new Map((await listWorkers(gw)).map((w) => [w.phone, w]));
  return raw.filter((o) => (o.wa_listen ?? '').trim() === 'yes').flatMap((o) => {
    const w = workers.get(normalizePhone(o.phone ?? ''));
    if (!w) return [];
    const m = (o.wa_matched ?? '').trim();
    return [{
      phone: w.phone, name: w.name, role: (w.admin ? 'admin' : w.role === 'manager' ? 'manager' : 'worker') as WaListened['role'],
      matched: (m === 'yes' || m === 'no' ? m : '') as WaListened['matched'], by: (o.wa_listen_by ?? '').trim(), at: (o.wa_listen_at ?? '').trim(),
      note: (o.wa_note ?? '').trim(),
    }];
  });
}

/** Which numbers are on WhatsApp — any worker (Hermes uses it to pick a channel), with when it was checked. */
export async function setWaMatched(gw: SheetsGateway, matched: Record<string, boolean>, nowMs = Date.now()): Promise<void> {
  const known = new Set((await listWorkers(gw)).map((w) => w.phone));
  const at = new Date(nowMs).toISOString();
  for (const [raw, ok] of Object.entries(matched)) {
    const phone = normalizePhone(raw);
    if (known.has(phone)) await updateWorkerCells(gw, phone, { wa_matched: ok ? 'yes' : 'no', wa_checked_at: at });
  }
}

/** Existing person → just listen. New number → a FlowCat person (invited, no ID yet) with this role. */
export async function addListenedPerson(
  gw: SheetsGateway,
  input: { phone: string; name: string; role: 'worker' | 'manager'; note?: string },
  by: string,
): Promise<{ ok: true; phone: string; created: boolean } | { ok: false; reason: 'invalid_phone' }> {
  const phone = normalizePhone(input.phone);
  if (!/^\d{9,15}$/.test(phone)) return { ok: false, reason: 'invalid_phone' };
  const existing = await findWorker(gw, phone);
  if (existing) {
    await setWaListen(gw, phone, true, by);
    if (input.note !== undefined) await setWaNote(gw, phone, input.note);
    return { ok: true, phone: existing.phone, created: false };
  }
  const r = await createInvite(gw, { phone, name: input.name.trim() });
  if (!r.ok) return { ok: false, reason: 'invalid_phone' };
  await updateWorkerCells(gw, phone, { role: input.role });
  await setWaListen(gw, phone, true, by);
  if (input.note !== undefined) await setWaNote(gw, phone, input.note);
  return { ok: true, phone, created: true };
}

/** since = when the current state began (a QR waiting while the listener reports every minute is still "not connected for N min"). */
/** groups: Roma's current WhatsApp groups (id + name), the latest list only — for the admin picker. */
export interface WaStatus { state: 'qr' | 'connected' | 'disconnected' | ''; qr: string; updatedAt: string; alertedAt: string; since: string; groups: WaGroupRef[] }
export interface WaGroupRef { jid: string; name: string }
const STATUS_TAB = 'WaStatus';
const STATUS_COLS = ['state', 'qr', 'updated_at', 'alerted_at', 'since', 'groups'];

function parseGroups(s: string | undefined): WaGroupRef[] {
  try { const a = JSON.parse(s || '[]'); return Array.isArray(a) ? a : []; } catch { return []; }
}

export async function getWaStatus(gw: SheetsGateway): Promise<WaStatus> {
  const o = rowsToObjects(await gw.readTab(STATUS_TAB))[0] ?? {};
  const st = (o.state ?? '').trim();
  return {
    state: (['qr', 'connected', 'disconnected'].includes(st) ? st : '') as WaStatus['state'],
    qr: o.qr ?? '', updatedAt: (o.updated_at ?? '').trim(), alertedAt: (o.alerted_at ?? '').trim(), since: (o.since ?? '').trim(),
    groups: parseGroups(o.groups),
  };
}

export async function saveWaStatus(gw: SheetsGateway, patch: Partial<WaStatus>): Promise<void> {
  const raw = await gw.readTab(STATUS_TAB);
  const cur = await getWaStatus(gw);
  const next = { ...cur, ...patch };
  if (patch.state !== undefined && (patch.state !== cur.state || !cur.since)) next.since = patch.since ?? patch.updatedAt ?? new Date().toISOString();
  // Back online: the next outage deserves its own alarm, not the 6-hour quiet of the last one.
  if (patch.state === 'connected' && cur.state !== 'connected' && patch.alertedAt === undefined) next.alertedAt = '';
  const row = [next.state, next.qr, next.updatedAt, next.alertedAt, next.since, JSON.stringify(next.groups)];
  if (!raw.length || raw[0].length < STATUS_COLS.length) await gw.writeHeaderRow(STATUS_TAB, STATUS_COLS);
  if (raw.length > 1) await gw.updateRow(STATUS_TAB, 2, row);
  else await gw.appendRow(STATUS_TAB, row);
}

const TEN_MIN = 10 * 60_000;
const SIX_H = 6 * 60 * 60_000;

/** Alarm when the listener was set up but hasn't reported in 10 min, or isn't connected for 10 min; once per 6 h. */
export function waAlertDue(s: WaStatus, nowMs: number): boolean {
  if (!s.updatedAt) return false;
  const silent = nowMs - Date.parse(s.updatedAt) > TEN_MIN;
  const stuck = s.state !== 'connected' && !!s.since && nowMs - Date.parse(s.since) > TEN_MIN;
  if (!silent && !stuck) return false;
  return !s.alertedAt || nowMs - Date.parse(s.alertedAt) > SIX_H;
}

/** A WhatsApp group admins picked to listen to (tab WaGroups; removing blanks the row). */
export interface WaGroup { jid: string; name: string; note: string; by: string; at: string }
const GROUPS_TAB = 'WaGroups';
const GROUPS_COLS = ['jid', 'name', 'note', 'by', 'at'];

export async function listWaGroups(gw: SheetsGateway): Promise<WaGroup[]> {
  return rowsToObjects(await gw.readTab(GROUPS_TAB)).filter((o) => (o.jid ?? '').trim()).map((o) => ({
    jid: o.jid.trim(), name: (o.name ?? '').trim(), note: (o.note ?? '').trim(), by: (o.by ?? '').trim(), at: (o.at ?? '').trim(),
  }));
}

/** Pick a group (or update its note). */
export async function setWaGroup(gw: SheetsGateway, g: { jid: string; name: string; note: string }, by: string): Promise<boolean> {
  const jid = g.jid.trim();
  if (!/^[\d-]+@g\.us$/.test(jid)) return false;
  const raw = await gw.readTab(GROUPS_TAB);
  if (!raw.length) await gw.writeHeaderRow(GROUPS_TAB, GROUPS_COLS);
  const row = [jid, g.name.trim().slice(0, 100), g.note.trim().slice(0, 1000), by, new Date().toISOString()];
  const i = raw.findIndex((r, n) => n > 0 && (r[0] ?? '').trim() === jid);
  if (i > 0) await gw.updateRow(GROUPS_TAB, i + 1, row);
  else await gw.appendRow(GROUPS_TAB, row);
  return true;
}

export async function removeWaGroup(gw: SheetsGateway, jid: string): Promise<boolean> {
  const i = (await gw.readTab(GROUPS_TAB)).findIndex((r, n) => n > 0 && (r[0] ?? '').trim() === jid.trim());
  if (i < 1) return false;
  await gw.updateRow(GROUPS_TAB, i + 1, GROUPS_COLS.map(() => ''));
  return true;
}
