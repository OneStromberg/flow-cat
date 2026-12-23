import type { SheetsGateway } from '@scourage/sheets-helper';
import { normalizePhone, todayISO, type Worker } from '@scourage/worklog-core';
import { loadRecords, type RecordRow } from './records';
import { addDays } from './schedule';

export type MyDay = Pick<RecordRow, 'key' | 'date' | 'location' | 'start' | 'end' | 'in' | 'out' | 'hours' | 'state' | 'approved'>;
export interface MyDays { month: string; today: string; days: MyDay[]; total: number; approvedUntil: string; holidays: Record<string, string> }

/** One month of a guard's own hours. The same numbers their manager sees, and nobody else's. */
export async function loadMyDays(gw: SheetsGateway, worker: Worker, month: string, tz: string, now = Date.now()): Promise<MyDays> {
  const today = todayISO(tz, new Date(now)), from = `${month}-01`, to = addDays(addDays(from, 31).slice(0, 8) + '01', -1);
  const d = await loadRecords(gw, { from, to }, tz, now);
  const days = from > today ? [] : d.rows.filter((r) => normalizePhone(r.phone) === worker.phone)
    .map(({ key, date, location, start, end, in: at, out, hours, state, approved }) => ({ key, date, location, start, end, in: at, out, hours, state, approved }));
  return { month, today, days, total: days.filter((r) => r.state !== 'typed').reduce((s, r) => s + r.hours, 0), approvedUntil: worker.hoursApprovedUntil ?? '', holidays: d.holidays };
}
