import type { SheetsGateway } from '@scourage/sheets-helper';
import {
  addCoverRequest, claimCover, instancesOverlap, isOnLeave, listAssignments, listAttendance, listCoverRequests, listInstances, listLeave, listWorkers,
  normalizePhone, removeAssignment, shiftEndMs, type CoverClaim, type CoverRequest, type ShiftInstance, type Worker,
} from '@scourage/worklog-core';
import { sendOfferToChatIds } from '../telegram';
import { countLines, loadCountData, total, type Line } from './count';
import { COUNT_DEFAULT } from './count-options';
import { chatHeld } from './held';

export interface Candidate { phone: string; name: string; knows: boolean; canMessage: boolean; hours: number }
export type CoverError = 'shift gone' | 'not free' | 'nobody reachable' | 'taken';
type Fail = { ok: false; error: CoverError };

/** Marks requests made in the new design; the older day-off flow keeps its own handling. */
const SOURCE = 'v2';
export const isV2Cover = (c: Pick<CoverRequest, 'source'>): boolean => c.source === SOURCE;

const same = (a: string, b: string) => normalizePhone(a) === normalizePhone(b);
const chatOf = (w: Worker) => (w.telegramChatId ?? '').trim();
function addDays(iso: string, n: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

type Window = Pick<ShiftInstance, 'id' | 'location' | 'date' | 'start' | 'end'>;

/** Active, registered guards who are not on this shift, not on another one at that time, and not on approved leave. */
async function freeFor(gw: SheetsGateway, shift: Window): Promise<Worker[]> {
  const [workers, assignments, near, leaves] = await Promise.all([
    listWorkers(gw), listAssignments(gw), listInstances(gw, { from: addDays(shift.date, -1), to: addDays(shift.date, 1) }), listLeave(gw, { status: 'approved' }),
  ]);
  const byId = new Map(near.filter((i) => i.status !== 'cancelled').map((i) => [i.id, i]));
  const busy = new Set(assignments.filter((a) => {
    const other = byId.get(a.instanceId);
    return a.instanceId === shift.id || (other && instancesOverlap(other, shift));
  }).map((a) => normalizePhone(a.employeePhone)));
  return workers.filter((w) => w.active && !w.onboarding && w.role !== 'admin' && !busy.has(normalizePhone(w.phone)) && !isOnLeave(leaves, w.phone, shift.date));
}

async function load(gw: SheetsGateway, instanceId: string, tz: string, now: number): Promise<{ ok: true; instance: ShiftInstance; workers: Worker[] } | Fail> {
  const instance = (await listInstances(gw, { from: '0000-01-01', to: '9999-12-31' })).find((i) => i.id === instanceId);
  if (!instance || instance.status === 'cancelled' || now >= shiftEndMs(instance.date, instance.start, instance.end, tz)) return { ok: false, error: 'shift gone' };
  return { ok: true, instance, workers: await freeFor(gw, instance) };
}

/** Those who know the site first, then those a message can reach, then the least worked this month. */
async function ranked(gw: SheetsGateway, shift: Window, workers: Worker[], tz: string, now: number): Promise<Candidate[]> {
  const worked = new Map<string, Line[]>();
  for (const l of countLines(await loadCountData(gw, { from: `${shift.date.slice(0, 7)}-01`, to: shift.date }, tz, now), COUNT_DEFAULT)) worked.set(l.phone, [...(worked.get(l.phone) ?? []), l]);
  return workers.map((w): Candidate => ({
    phone: w.phone, name: w.name || w.phone, knows: w.places.includes(shift.location), canMessage: !!chatOf(w),
    hours: total(worked.get(normalizePhone(w.phone)) ?? [], (l) => l.hours),
  })).sort((a, b) => Number(b.knows) - Number(a.knows) || Number(b.canMessage) - Number(a.canMessage) || a.hours - b.hours || a.name.localeCompare(b.name));
}

/** Who could take this shift. */
export async function eligibleForCover(gw: SheetsGateway, instanceId: string, tz: string, now = Date.now()): Promise<{ ok: true; people: Candidate[] } | Fail> {
  const r = await load(gw, instanceId, tz, now);
  return r.ok ? { ok: true, people: await ranked(gw, r.instance, r.workers, tz, now) } : r;
}

/** Who could take a shift that is only being planned. */
export async function eligibleForNew(gw: SheetsGateway, shift: Omit<Window, 'id'>, tz: string, now = Date.now()): Promise<Candidate[]> {
  const window = { ...shift, id: '' };
  return ranked(gw, window, await freeFor(gw, window), tz, now);
}

/** Offers the shift to the chosen guards in Telegram. The first to tap the button gets it (telegram webhook → claimCover). */
export async function askCover(gw: SheetsGateway, p: { instanceId: string; replace: string; phones: string[]; tz: string }): Promise<{ ok: true; sent: number } | Fail> {
  const r = await load(gw, p.instanceId, p.tz, Date.now());
  if (!r.ok) return r;
  const chats = r.workers.filter((w) => p.phones.some((x) => same(x, w.phone))).map(chatOf).filter((c) => c && !chatHeld(c));
  if (!chats.length) return { ok: false, error: 'nobody reachable' };
  const cover = await addCoverRequest(gw, p.instanceId, p.replace, SOURCE);
  const { location, date, start, end } = r.instance;
  const sent = await sendOfferToChatIds(chats, `🆘 Нужна замена\n📍 ${location}\n📅 ${date.slice(8, 10)}.${date.slice(5, 7)} ${start}–${end}`,
    { inline_keyboard: [[{ text: '✅ Беру смену', callback_data: `cover:${cover.id}` }]] });
  return { ok: true, sent };
}

/** Puts one guard on the shift now. Goes through a cover request too, so "who replaced whom" is kept in one place. */
export async function assignCover(gw: SheetsGateway, p: { instanceId: string; replace: string; phone: string; by: string; tz: string }): Promise<{ ok: true } | Fail> {
  const r = await load(gw, p.instanceId, p.tz, Date.now());
  if (!r.ok) return r;
  const worker = r.workers.find((w) => same(w.phone, p.phone));
  if (!worker) return { ok: false, error: 'not free' };
  const cover = await addCoverRequest(gw, p.instanceId, p.replace, SOURCE);
  const claim = await claimCover(gw, cover.id, worker.phone, p.by);
  if (!claim.ok) return { ok: false, error: 'taken' };
  await finishCover(gw, claim.cover, p.by);
  return { ok: true };
}

/** A guard taps "take the shift" on an offer from the new design: only while the place still needs someone. */
export async function takeCover(gw: SheetsGateway, cover: CoverRequest, phone: string, tz: string, now = Date.now()): Promise<CoverClaim | { ok: false; reason: 'not_needed' }> {
  if (cover.status === 'open' && !(await placeOpen(gw, cover.instanceId, cover.freedPhone, tz, now))) return { ok: false, reason: 'not_needed' };
  const claim = await claimCover(gw, cover.id, phone);
  if (claim.ok) await finishCover(gw, claim.cover);
  return claim;
}

/** Does this shift still need a person? `leaving` does not count unless they checked in after all. */
async function placeOpen(gw: SheetsGateway, instanceId: string, leaving: string, tz: string, now: number): Promise<boolean> {
  const instance = (await listInstances(gw, { from: '0000-01-01', to: '9999-12-31' })).find((i) => i.id === instanceId);
  if (!instance || instance.status === 'cancelled' || now >= shiftEndMs(instance.date, instance.start, instance.end, tz)) return false;
  const [assignments, records] = await Promise.all([listAssignments(gw, { instanceId }), listAttendance(gw, { instanceId })]);
  const covering = assignments.filter((a) => {
    const mine = records.filter((x) => same(x.employeePhone, a.employeePhone));
    if (mine.length) return mine.some((x) => x.status === 'open'); // here now, or already gone
    return a.confirmed !== 'no' && !(leaving && same(a.employeePhone, leaving));
  });
  return covering.length < (Number(instance.headcount) || 1);
}

/**
 * Someone took the shift. The guard they replace comes off it, unless that guard did check in (their hours stay).
 * When nobody is missing any more, every other open offer for the shift is closed, whoever made it.
 */
export async function finishCover(gw: SheetsGateway, cover: CoverRequest, by?: string): Promise<void> {
  if (cover.freedPhone) {
    const came = (await listAttendance(gw, { instanceId: cover.instanceId })).some((a) => same(a.employeePhone, cover.freedPhone));
    if (!came) await removeAssignment(gw, cover.instanceId, cover.freedPhone);
  }
  if (await placeOpen(gw, cover.instanceId, '', 'UTC', 0)) return;
  for (const c of await listCoverRequests(gw)) {
    // Claimed for the guard who is on the shift already, so it changes nothing but the offer.
    if (c.instanceId === cover.instanceId && c.status === 'open') await claimCover(gw, c.id, cover.filledBy, by);
  }
}
