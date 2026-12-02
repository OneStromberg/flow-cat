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
    : { wa_listen: '', wa_matched: '', wa_listen_by: '', wa_listen_at: '' }); // the note stays for next time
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

export async function setWaMatched(gw: SheetsGateway, matched: Record<string, boolean>): Promise<void> {
  const listened = new Map((await listWaListen(gw)).map((p) => [p.phone, p]));
  for (const [raw, ok] of Object.entries(matched)) {
    const p = listened.get(normalizePhone(raw));
    const v = ok ? 'yes' : 'no';
    if (p && p.matched !== v) await updateWorkerCells(gw, p.phone, { wa_matched: v });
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
export interface WaStatus { state: 'qr' | 'connected' | 'disconnected' | ''; qr: string; updatedAt: string; alertedAt: string; since: string }
const STATUS_TAB = 'WaStatus';
const STATUS_COLS = ['state', 'qr', 'updated_at', 'alerted_at', 'since'];

export async function getWaStatus(gw: SheetsGateway): Promise<WaStatus> {
  const o = rowsToObjects(await gw.readTab(STATUS_TAB))[0] ?? {};
  const st = (o.state ?? '').trim();
  return {
    state: (['qr', 'connected', 'disconnected'].includes(st) ? st : '') as WaStatus['state'],
    qr: o.qr ?? '', updatedAt: (o.updated_at ?? '').trim(), alertedAt: (o.alerted_at ?? '').trim(), since: (o.since ?? '').trim(),
  };
}

export async function saveWaStatus(gw: SheetsGateway, patch: Partial<WaStatus>): Promise<void> {
  const raw = await gw.readTab(STATUS_TAB);
  const cur = await getWaStatus(gw);
  const next = { ...cur, ...patch };
  if (patch.state !== undefined && (patch.state !== cur.state || !cur.since)) next.since = patch.since ?? patch.updatedAt ?? new Date().toISOString();
  // Back online: the next outage deserves its own alarm, not the 6-hour quiet of the last one.
  if (patch.state === 'connected' && cur.state !== 'connected' && patch.alertedAt === undefined) next.alertedAt = '';
  const row = [next.state, next.qr, next.updatedAt, next.alertedAt, next.since];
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
