import { objectToRow, rowsToObjects, type SheetsGateway } from '@scourage/sheets-helper';
import { stateHoliday } from './state-holidays.ts';

/** The company's own special days, marked in lists and reports. Typed in by an admin; the official holidays are in state-holidays.ts. */
export interface Holiday { id: string; date: string; name: string }

const TAB = 'Holidays';
const COLUMNS = ['id', 'date', 'name', 'status', 'added_by', 'added_at', 'removed_by', 'removed_at'];

async function header(gw: SheetsGateway): Promise<string[]> {
  const rows = await gw.readTab(TAB).catch(() => [] as string[][]);
  const existing = rows[0]?.length ? rows[0].map((h) => h.trim()) : [];
  const full = [...existing, ...COLUMNS.filter((c) => !existing.includes(c))];
  if (full.length !== existing.length) await gw.writeHeaderRow(TAB, full);
  return full;
}

export async function listHolidays(gw: SheetsGateway): Promise<Holiday[]> {
  // No table yet = no holidays entered.
  return rowsToObjects(await gw.readTab(TAB).catch(() => [] as string[][]))
    .filter((o) => (o.id ?? '').trim() && (o.status ?? '').trim() !== 'removed')
    .map((o) => ({ id: o.id.trim(), date: (o.date ?? '').trim(), name: (o.name ?? '').trim() }))
    .sort((a, b) => a.date.localeCompare(b.date));
}

export async function addHoliday(gw: SheetsGateway, input: { date: string; name: string; by: string }): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const date = input.date.trim(), name = input.name.trim().slice(0, 80);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(`${date}T00:00:00Z`))) return { ok: false, error: 'Choose a date' };
  if (!name) return { ok: false, error: 'Write a name' };
  const official = stateHoliday(date);
  if (official) return { ok: false, error: `${official.name} is on the official list already` };
  if ((await listHolidays(gw)).some((h) => h.date === date)) return { ok: false, error: 'This date is on the list already' };
  const cols = await header(gw);
  const id = 'hol_' + crypto.randomUUID().slice(0, 8);
  await gw.appendRow(TAB, objectToRow({ id, date, name, status: '', added_by: input.by, added_at: new Date().toISOString() }, cols));
  return { ok: true, id };
}

export async function removeHoliday(gw: SheetsGateway, id: string, by: string): Promise<boolean> {
  const cols = await header(gw);
  const rows = await gw.readTab(TAB);
  const i = rows.findIndex((r, k) => k > 0 && (r[cols.indexOf('id')] ?? '').trim() === id);
  if (!id || i < 0) return false;
  const row = [...rows[i]];
  while (row.length < cols.length) row.push('');
  row[cols.indexOf('status')] = 'removed';
  row[cols.indexOf('removed_by')] = by;
  row[cols.indexOf('removed_at')] = new Date().toISOString();
  await gw.updateRow(TAB, i + 1, row);
  return true;
}
