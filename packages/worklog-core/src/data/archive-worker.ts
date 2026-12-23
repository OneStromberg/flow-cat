import { rowsToObjects, type SheetsGateway } from '@scourage/sheets-helper';
import { listAttendance } from './attendance.ts';
import { updateWorkerCells } from './onboarding.ts';
import { normalizePhone } from './phone.ts';
import { listAssignments, listRecurring, removeAssignment, removeRecurring } from './shift-assignments.ts';
import { listInstances } from './shift-instances.ts';
import { findWorker } from './workers.ts';
import { shiftEndMs, todayISO } from '../time/dates.ts';

/** Every table that says something about a person's work. One row in any of them = the person has a history. */
const HISTORY: Array<[tab: string, column: string]> = [
  ['Attendance', 'employee_phone'], ['ShiftAssignments', 'employee_phone'], ['WorkLogs', 'phone'], ['Leave', 'employee_phone'], ['Adjustments', 'employee_phone'],
];

/** A table that can't be read counts as history: when in doubt a person is archived, never deleted. */
export async function hasHistory(gw: SheetsGateway, phone: string): Promise<boolean> {
  const p = normalizePhone(phone);
  for (const [tab, col] of HISTORY) {
    // A phone may be stored in either form, so the whole table is read.
    const table = await gw.readTab(tab).catch(() => null);
    if (!table) return true;
    const rows = rowsToObjects(table);
    if (rows.some((o) => normalizePhone(o[col] ?? '') === p)) return true;
  }
  return false;
}

export type ArchiveResult = { ok: true; deleted: boolean; freed: number } | { ok: false; error: 'not found' | 'on shift' };

/**
 * Takes a person off the team. Someone with any history is archived: they can no longer log in or be planned, their past
 * hours stay. Someone without is deleted for good. Their coming shifts become open, and weekly templates let go of them,
 * otherwise the next night's run would plan them again.
 */
export async function archiveWorker(gw: SheetsGateway, phone: string, tz: string, now = Date.now()): Promise<ArchiveResult> {
  const worker = await findWorker(gw, phone);
  if (!worker) return { ok: false, error: 'not found' };
  const p = worker.phone;
  const records = await listAttendance(gw, { employeePhone: p });
  if (records.some((a) => a.status === 'open' && now - Date.parse(a.checkInAt) < 24 * 3600_000)) return { ok: false, error: 'on shift' };
  const history = await hasHistory(gw, p);

  for (const r of await listRecurring(gw)) if (r.active && normalizePhone(r.employeePhone) === p) await removeRecurring(gw, r.templateId, r.employeePhone);
  const recorded = new Set(records.map((a) => a.instanceId));
  const coming = new Set((await listInstances(gw, { from: todayISO(tz, new Date(now)), to: '9999-12-31' }))
    .filter((i) => i.status !== 'cancelled' && shiftEndMs(i.date, i.start, i.end, tz) > now && !recorded.has(i.id)).map((i) => i.id));
  let freed = 0;
  for (const a of await listAssignments(gw)) {
    if (normalizePhone(a.employeePhone) !== p || !coming.has(a.instanceId)) continue;
    await removeAssignment(gw, a.instanceId, a.employeePhone);
    freed++;
  }

  if (history) {
    await updateWorkerCells(gw, p, { active: 'no' });
    return { ok: true, deleted: false, freed };
  }
  // Rows are blanked, never removed: other rows are found by their number.
  const rows = await gw.readTab('Workers');
  const col = rows[0].map((h) => h.trim()).indexOf('phone');
  const i = rows.findIndex((r, k) => k > 0 && normalizePhone(r[col] ?? '') === p);
  await gw.updateRow('Workers', i + 1, rows[0].map(() => ''));
  return { ok: true, deleted: true, freed };
}

export async function restoreWorker(gw: SheetsGateway, phone: string): Promise<boolean> {
  return updateWorkerCells(gw, normalizePhone(phone), { active: 'yes' });
}
