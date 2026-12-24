import { objectToRow, type SheetsGateway } from '@scourage/sheets-helper';
import { normalizePhone } from '../data/phone.ts';
import { hoursApproved, type Worker } from '../data/workers.ts';
import type { Question } from '../questions/types.ts';
import { validateAnswers } from '../submit/validate-answers.ts';
import { buildWorklogRecord } from '../submit/build-record.ts';

export interface WorkEntry {
  id: string;
  rowNumber: number; // 1-based sheet row
  phone: string;
  locked: boolean;
  hours: string;
  values: Record<string, string>;
}

function rowToObject(header: string[], row: string[]): Record<string, string> {
  const o: Record<string, string> = {};
  header.forEach((h, i) => {
    if (h) o[h] = (row[i] ?? '').toString();
  });
  return o;
}

async function readEntries(gateway: SheetsGateway): Promise<{ header: string[]; entries: WorkEntry[] }> {
  const rows = await gateway.readTab('WorkLogs');
  if (rows.length === 0) return { header: [], entries: [] };
  const header = rows[0].map((h) => h.trim());
  const entries: WorkEntry[] = [];
  for (let k = 1; k < rows.length; k++) {
    const values = rowToObject(header, rows[k]);
    entries.push({
      id: (values.id ?? '').trim(),
      rowNumber: k + 1,
      phone: values.phone ?? '',
      locked: (values.locked ?? '').trim().toLowerCase() === 'yes',
      hours: values.hours ?? '',
      values,
    });
  }
  // A deleted entry keeps its row, with who deleted it and when, but counts nowhere.
  return { header, entries: entries.filter((e) => !(e.values.deleted_at ?? '').trim()) };
}

export async function listWorkerEntries(gateway: SheetsGateway, phone: string): Promise<WorkEntry[]> {
  const { entries } = await readEntries(gateway);
  const target = normalizePhone(phone);
  return entries.filter((e) => normalizePhone(e.phone) === target).reverse();
}

/** Hand-typed hours (WorkLogs) dated from..to, for the per-shift attendance view. */
export async function listManualEntries(gateway: SheetsGateway, range: { from: string; to: string }): Promise<import('../data/shift-attendance.ts').ManualEntry[]> {
  const { entries } = await readEntries(gateway);
  return entries
    .map((e) => ({ id: e.id || `row${e.rowNumber}`, phone: normalizePhone(e.phone), date: (e.values.date ?? '').trim(), place: (e.values.place ?? '').trim(), start: (e.values.start ?? '').trim(), end: (e.values.end ?? '').trim(), hours: e.hours.trim() }))
    .filter((e) => e.phone && e.date >= range.from && e.date <= range.to);
}

export async function getEntry(gateway: SheetsGateway, id: string): Promise<WorkEntry | null> {
  const t = (id ?? '').trim();
  if (!t) return null;
  const { entries } = await readEntries(gateway);
  return entries.find((e) => e.id === t) ?? null;
}

/** Takes hand-typed hours out of every list, report and payroll. The row stays with who deleted it and when. */
export async function deleteEntry(gateway: SheetsGateway, id: string, by: string): Promise<boolean> {
  const { header, entries } = await readEntries(gateway);
  const entry = entries.find((e) => (e.id || `row${e.rowNumber}`) === id.trim()); // old rows have no id, see listManualEntries
  if (!entry) return false;
  const full = [...header, ...['deleted_by', 'deleted_at'].filter((c) => !header.includes(c))];
  if (full.length !== header.length) await gateway.writeHeaderRow('WorkLogs', full);
  await gateway.updateRow('WorkLogs', entry.rowNumber, objectToRow({ ...entry.values, deleted_by: by, deleted_at: new Date().toISOString() }, full));
  return true;
}

export async function updateEntry(
  gateway: SheetsGateway,
  id: string,
  answers: Record<string, string>,
  worker: Worker,
  questions: Question[],
  tz: string,
  now: Date,
): Promise<{ ok: true } | { ok: false; reason: 'not_found' | 'forbidden' | 'locked' } | { ok: false; errors: Record<string, string> }> {
  const { header, entries } = await readEntries(gateway);
  const entry = entries.find((e) => e.id === (id ?? '').trim());
  if (!entry) return { ok: false, reason: 'not_found' };
  if (normalizePhone(entry.phone) !== normalizePhone(worker.phone)) return { ok: false, reason: 'forbidden' };
  // Locked by hand, or the manager approved hours for that day (old date or the new one).
  if (entry.locked || hoursApproved(entry.values.date, worker) || hoursApproved(answers.date, worker)) return { ok: false, reason: 'locked' };

  const v = validateAnswers(questions, answers, worker, tz, now);
  if (!v.ok) return { ok: false, errors: v.errors };

  const { record } = buildWorklogRecord(worker, questions, answers, now);
  // preserve original logged_at, id, and locked
  record.logged_at = entry.values.logged_at ?? record.logged_at;
  record.id = entry.id;
  record.locked = entry.values.locked ?? '';
  await gateway.updateRow('WorkLogs', entry.rowNumber, objectToRow(record, header));
  return { ok: true };
}
