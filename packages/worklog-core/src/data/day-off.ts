import { objectToRow, rowsToObjects, type SheetsGateway } from '@scourage/sheets-helper';
import { addLeave, listLeave, setLeaveStatus, isOnLeave } from './leave.ts';
import { listAssignments, removeAssignment, assignManual, type ShiftAssignment } from './shift-assignments.ts';
import { listInstances, type ShiftInstance } from './shift-instances.ts';
import { instancesOverlap } from './conflicts.ts';
import type { Worker } from './workers.ts';

/**
 * Day-off requests that arrive by phone (Vapi call secretary):
 * call → pending Leave(s) tagged `call:<callId>` → manager approves → worker is taken off
 * those shifts → each freed shift becomes a CoverRequest offered to other workers; first to accept gets it.
 */

const COVER_TAB = 'CoverRequests';
const COVER_COLUMNS = ['id', 'instance_id', 'freed_phone', 'source', 'status', 'filled_by', 'created_at', 'filled_at'];
const MAX_DATES = 14;

export interface CoverRequest {
  id: string;
  instanceId: string;
  freedPhone: string;
  source: string;
  status: 'open' | 'filled';
  filledBy: string;
  /** ISO time someone took it; '' while open. */
  filledAt: string;
}

const ISO = /(\d{4})-(\d{2})-(\d{2})/;

function addDays(iso: string, n: number): string {
  const d = new Date(iso + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/**
 * The extractor LLM doesn't know today's date, so it may get the year wrong. Keep its month-day and
 * pick the next such date on/after the call date. Accepts an array or a comma/space separated string.
 */
export function normalizeRequestedDates(raw: unknown, callDate: string): string[] {
  const parts = Array.isArray(raw) ? raw.map(String) : typeof raw === 'string' ? raw.split(/[,;\s]+/) : [];
  const year = Number(callDate.slice(0, 4));
  const out = new Set<string>();
  for (const p of parts) {
    const m = p.match(ISO);
    if (!m) continue;
    const md = `${m[2]}-${m[3]}`;
    let d = `${year}-${md}`;
    if (Number.isNaN(Date.parse(d + 'T00:00:00Z'))) continue;
    if (d < callDate) d = `${year + 1}-${md}`;
    out.add(d);
  }
  return [...out].sort().slice(0, MAX_DATES);
}

/** Consecutive dates → [from, to] ranges, so Mon+Thu doesn't become Mon..Thu. */
export function dateRanges(dates: string[]): Array<{ from: string; to: string }> {
  const ranges: Array<{ from: string; to: string }> = [];
  for (const d of [...dates].sort()) {
    const last = ranges[ranges.length - 1];
    if (last && addDays(last.to, 1) === d) last.to = d;
    else ranges.push({ from: d, to: d });
  }
  return ranges;
}

const callTag = (callId: string) => `call:${callId}`;

/** Creates pending leave for the requested dates. Returns the leave ids. */
export async function createCallDayOff(
  gw: SheetsGateway,
  input: { callId: string; phone: string; dates: string[]; reason: string },
): Promise<string[]> {
  const ids: string[] = [];
  for (const r of dateRanges(input.dates)) {
    const res = await addLeave(gw, { employeePhone: input.phone, type: 'other', from: r.from, to: r.to, reason: input.reason, createdBy: callTag(input.callId) });
    if (res.ok) ids.push(res.id);
  }
  return ids;
}

/** The worker's (non-cancelled) shifts on the given dates. */
export async function shiftsOnDates(gw: SheetsGateway, phone: string, dates: string[]): Promise<ShiftInstance[]> {
  if (!dates.length) return [];
  const want = new Set(dates);
  const [instances, assignments] = await Promise.all([
    listInstances(gw, { from: dates[0], to: dates[dates.length - 1] }),
    listAssignments(gw, { employeePhone: phone }),
  ]);
  const mine = new Set(assignments.map((a) => a.instanceId));
  return instances
    .filter((i) => want.has(i.date) && mine.has(i.id) && i.status !== 'cancelled')
    .sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start));
}

function leaveDates(from: string, to: string): string[] {
  const out: string[] = [];
  for (let d = from; d <= to && out.length < 62; d = addDays(d, 1)) out.push(d);
  return out;
}

export type DayOffDecision =
  | { ok: true; phone: string; dates: string[]; covers: Array<{ cover: CoverRequest; instance: ShiftInstance }> }
  | { ok: false; reason: 'not_found' | 'already_decided' };

/**
 * Approve: leave → approved, worker removed from those shifts, one open CoverRequest per freed shift.
 * Deny: leave → denied. Idempotent per call (a second tap returns already_decided).
 */
export async function decideCallDayOff(gw: SheetsGateway, callId: string, approve: boolean): Promise<DayOffDecision> {
  const leaves = (await listLeave(gw, {})).filter((l) => l.createdBy === callTag(callId));
  if (!leaves.length) return { ok: false, reason: 'not_found' };
  if (!(await gw.tryClaim(`dayoff|${callId}`, Infinity))) return { ok: false, reason: 'already_decided' };

  const phone = leaves[0].employeePhone;
  const dates = leaves.flatMap((l) => leaveDates(l.from, l.to));
  for (const l of leaves) await setLeaveStatus(gw, l.id, approve ? 'approved' : 'denied');
  if (!approve) return { ok: true, phone, dates, covers: [] };

  const covers: Array<{ cover: CoverRequest; instance: ShiftInstance }> = [];
  for (const inst of await shiftsOnDates(gw, phone, dates)) {
    await removeAssignment(gw, inst.id, phone);
    covers.push({ cover: await addCoverRequest(gw, inst.id, phone, callTag(callId)), instance: inst });
  }
  return { ok: true, phone, dates, covers };
}

export async function addCoverRequest(gw: SheetsGateway, instanceId: string, freedPhone: string, source: string): Promise<CoverRequest> {
  const id = 'cv_' + crypto.randomUUID().slice(0, 8);
  const rows = await gw.readTab(COVER_TAB);
  const existing = rows[0] && rows[0].length ? rows[0].map((h) => h.trim()) : [];
  const header = [...existing];
  for (const c of COVER_COLUMNS) if (!header.includes(c)) header.push(c);
  if (existing.length === 0 || header.length !== existing.length) await gw.writeHeaderRow(COVER_TAB, header);
  const record = { id, instance_id: instanceId, freed_phone: freedPhone, source, status: 'open', filled_by: '', created_at: new Date().toISOString(), filled_at: '' };
  await gw.appendRow(COVER_TAB, objectToRow(record, header));
  return { id, instanceId, freedPhone, source, status: 'open', filledBy: '', filledAt: '' };
}

export async function listCoverRequests(gw: SheetsGateway): Promise<CoverRequest[]> {
  return rowsToObjects(await gw.readTab(COVER_TAB))
    .filter((o) => (o.id ?? '').trim() !== '')
    .map((o) => ({
      id: o.id.trim(),
      instanceId: (o.instance_id ?? '').trim(),
      freedPhone: (o.freed_phone ?? '').trim(),
      source: (o.source ?? '').trim(),
      status: o.status === 'filled' ? 'filled' : 'open',
      filledBy: (o.filled_by ?? '').trim(),
      filledAt: (o.filled_at ?? '').trim(),
    }));
}

/**
 * Who to offer a freed shift to: active workers with Telegram, not the one taking the day off,
 * not on approved leave that day, not already on an overlapping shift. Prefers workers who list
 * the shift's place; if none do, offers to everyone eligible.
 */
export function coverCandidates(
  workers: Worker[],
  instance: ShiftInstance,
  ctx: { excludePhone: string; assignments: ShiftAssignment[]; instancesById: Map<string, ShiftInstance>; approvedLeaves: Parameters<typeof isOnLeave>[0] },
): Worker[] {
  const busy = new Set(
    ctx.assignments
      .filter((a) => {
        const other = ctx.instancesById.get(a.instanceId);
        return other && other.id !== instance.id && instancesOverlap(other, instance);
      })
      .map((a) => a.employeePhone),
  );
  const eligible = workers.filter(
    (w) =>
      w.active &&
      (w.telegramChatId ?? '').trim() !== '' &&
      w.phone !== ctx.excludePhone &&
      !busy.has(w.phone) &&
      !isOnLeave(ctx.approvedLeaves, w.phone, instance.date),
  );
  const local = eligible.filter((w) => w.places.includes(instance.location));
  return local.length ? local : eligible;
}

export type CoverClaim =
  | { ok: true; cover: CoverRequest; instanceId: string }
  | { ok: false; reason: 'not_found' | 'taken' };

/** First worker to tap "take the shift" wins; they're assigned to the instance. */
export async function claimCover(gw: SheetsGateway, coverId: string, phone: string, assignedBy = 'telegram-cover'): Promise<CoverClaim> {
  const rows = await gw.readTab(COVER_TAB);
  const header = (rows[0] ?? []).map((h) => h.trim());
  const idx = rows.findIndex((r, i) => i > 0 && (r[header.indexOf('id')] ?? '').trim() === coverId);
  if (idx < 0) return { ok: false, reason: 'not_found' };
  const cover = (await listCoverRequests(gw)).find((c) => c.id === coverId)!;
  if (cover.status === 'filled' || !(await gw.tryClaim(`cover|${coverId}`, Infinity))) return { ok: false, reason: 'taken' };
  await assignManual(gw, cover.instanceId, phone, assignedBy);
  const row = [...rows[idx]];
  while (row.length < header.length) row.push('');
  row[header.indexOf('status')] = 'filled';
  row[header.indexOf('filled_by')] = phone;
  const filledAt = new Date().toISOString();
  row[header.indexOf('filled_at')] = filledAt;
  await gw.updateRow(COVER_TAB, idx + 1, row);
  return { ok: true, cover: { ...cover, status: 'filled', filledBy: phone, filledAt }, instanceId: cover.instanceId };
}
