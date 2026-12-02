import { rowsToObjects, type SheetsGateway } from '@scourage/sheets-helper';
import { normalizePhone } from './phone.ts';
import { listWorkers, findWorker } from './workers.ts';
import { listInstances } from './shift-instances.ts';
import { listAssignments, ensureAssignHeader } from './shift-assignments.ts';
import { updateWorkerCells, newInviteCode } from './onboarding.ts';

/**
 * "Who is ready for <date>": each assigned worker is confirmed / declined / has the app but hasn't
 * answered / has no app. Feeds the evening readiness card (and later the Hermes agent).
 */
export type ReadyStatus = 'confirmed' | 'declined' | 'app' | 'noapp';

export interface Readiness {
  date: string;
  shifts: Array<{
    instanceId: string; location: string; start: string; end: string;
    people: Array<{ phone: string; name: string; status: ReadyStatus }>;
  }>;
  counts: Record<'confirmed' | 'declined' | 'app' | 'noapp', number>;
}

/** Worker's yes/no to an assigned shift. False when they aren't assigned to it. */
export async function setShiftConfirmation(gw: SheetsGateway, instanceId: string, phone: string, answer: 'yes' | 'no'): Promise<boolean> {
  const header = await ensureAssignHeader(gw);
  const rows = await gw.readTab('ShiftAssignments');
  const target = normalizePhone(phone);
  const [ii, pi, si] = ['instance_id', 'employee_phone', 'status'].map((c) => header.indexOf(c));
  const i = rows.findIndex((r, idx) => idx > 0 && (r[ii] ?? '').trim() === instanceId
    && normalizePhone(r[pi] ?? '') === target && (r[si] ?? '').trim() === 'assigned');
  if (i < 0) return false;
  const row = [...rows[i]];
  while (row.length < header.length) row.push('');
  row[header.indexOf('confirmed')] = answer;
  row[header.indexOf('confirmed_at')] = new Date().toISOString();
  await gw.updateRow('ShiftAssignments', i + 1, row);
  return true;
}

/** Marks that the worker opened the app on `today`. Returns true only when it wrote. */
export async function touchLastSeen(gw: SheetsGateway, phone: string, today: string): Promise<boolean> {
  const w = await findWorker(gw, phone);
  if (!w || w.lastSeen === today) return false;
  return updateWorkerCells(gw, w.phone, { last_seen: today });
}

/**
 * Send an existing worker (not using the app) through the invitation link: install → log in → profile → notifications.
 * With an ID already on file they start at the install step; without one they set it first.
 */
export async function inviteToApp(
  gw: SheetsGateway,
  phone: string,
): Promise<{ ok: true; code: string; name: string; phone: string } | { ok: false; reason: 'not_found' | 'uses_app' }> {
  const workers = await listWorkers(gw);
  const w = workers.find((x) => x.phone === normalizePhone(phone));
  if (!w) return { ok: false, reason: 'not_found' };
  if (!w.onboarding && (await usesApp(gw, [w.phone])).has(w.phone)) return { ok: false, reason: 'uses_app' };
  let code = w.inviteCode ?? '';
  if (!code) {
    const taken = new Set(workers.map((x) => x.inviteCode).filter(Boolean));
    do code = newInviteCode(); while (taken.has(code));
  }
  const onboarding = w.onboarding || (w.teudatZeut ? 'password' : 'invited');
  await updateWorkerCells(gw, w.phone, { invite_code: code, onboarding });
  return { ok: true, code, name: w.name, phone: w.phone };
}

/** Phones that use the app: opened it (last_seen), ever checked in, or have push turned on. */
async function usesApp(gw: SheetsGateway, phones: string[]): Promise<Set<string>> {
  const want = new Set(phones);
  const [workers, att, push] = await Promise.all([
    listWorkers(gw),
    gw.readTab('Attendance').then(rowsToObjects),
    gw.readTab('PushSubscriptions').then(rowsToObjects).catch(() => []),
  ]);
  const out = new Set<string>();
  for (const w of workers) if (want.has(w.phone) && w.lastSeen) out.add(w.phone);
  for (const a of att) { const p = normalizePhone(a.employee_phone ?? ''); if (want.has(p) && a.check_in_at) out.add(p); }
  for (const s of push) { const p = normalizePhone(s.phone ?? ''); if (want.has(p) && (s.active ?? 'yes') !== 'no') out.add(p); }
  return out;
}

export async function loadReadiness(gw: SheetsGateway, date: string): Promise<Readiness> {
  const [instances, assignments, workers] = await Promise.all([
    listInstances(gw, { from: date, to: date }),
    listAssignments(gw),
    listWorkers(gw),
  ]);
  const shifts = instances.filter((i) => i.date === date && i.status !== 'cancelled')
    .sort((a, b) => (a.start + a.location).localeCompare(b.start + b.location));
  const ids = new Set(shifts.map((s) => s.id));
  const mine = assignments.filter((a) => ids.has(a.instanceId));
  const app = await usesApp(gw, mine.map((a) => normalizePhone(a.employeePhone)));
  const name = new Map(workers.map((w) => [w.phone, w.name]));
  const counts = { confirmed: 0, declined: 0, app: 0, noapp: 0 };
  const result: Readiness = { date, counts, shifts: [] };
  for (const s of shifts) {
    const people = mine.filter((a) => a.instanceId === s.id).map((a) => {
      const phone = normalizePhone(a.employeePhone);
      const status: ReadyStatus = a.confirmed === 'yes' ? 'confirmed' : a.confirmed === 'no' ? 'declined' : app.has(phone) ? 'app' : 'noapp';
      counts[status === 'declined' ? 'declined' : status]++;
      return { phone, name: name.get(phone) || phone, status };
    });
    if (people.length) result.shifts.push({ instanceId: s.id, location: s.location, start: s.start, end: s.end, people });
  }
  return result;
}

const WD = ['Вс', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб'];
const MARK: Record<ReadyStatus, string> = { confirmed: '✅', declined: '❌', app: '⏳', noapp: '📵' };
const NOTE: Record<ReadyStatus, string> = { confirmed: '', declined: ' — не сможет', app: ' — не подтвердил(а)', noapp: ' — нет приложения' };

/** Russian card text for the managers' group. */
export function buildReadiness(r: Readiness): string {
  const d = new Date(r.date + 'T12:00:00Z');
  const day = `${WD[d.getUTCDay()]} ${r.date.slice(8, 10)}.${r.date.slice(5, 7)}`;
  const total = r.counts.confirmed + r.counts.declined + r.counts.app + r.counts.noapp;
  if (!total) return `📋 Готовность на ${day}: смен нет.`;
  const head = `📋 Готовность на ${day} — ${total} чел.: ✅ ${r.counts.confirmed} · ⏳ ${r.counts.app} · 📵 ${r.counts.noapp}${r.counts.declined ? ` · ❌ ${r.counts.declined}` : ''}`;
  const blocks = r.shifts.map((s) => [`📍 ${s.location} ${s.start}–${s.end}`, ...s.people.map((p) => `${MARK[p.status]} ${p.name}${NOTE[p.status]}`)].join('\n'));
  return `${head}\n\n${blocks.join('\n\n')}`;
}
