import { objectToRow, rowsToObjects, type SheetsGateway } from '@scourage/sheets-helper';
import { normalizePhone } from './phone.ts';

/** A guard asked for help with a shift from the app. Kept so managers see it in their list, not only in a chat. */
export interface HelpRequest { id: string; instanceId: string; phone: string; kind: string; problem: string; meters: string; at: string }

const TAB = 'HelpRequests';
const COLUMNS = ['id', 'instance_id', 'phone', 'kind', 'problem', 'meters', 'created_at'];

export async function addHelpRequest(gw: SheetsGateway, r: Omit<HelpRequest, 'id' | 'at'>): Promise<void> {
  const rows = await gw.readTab(TAB).catch(() => [] as string[][]);
  const existing = rows[0]?.length ? rows[0].map((h) => h.trim()) : [];
  const cols = [...existing, ...COLUMNS.filter((c) => !existing.includes(c))];
  if (cols.length !== existing.length) await gw.writeHeaderRow(TAB, cols);
  await gw.appendRow(TAB, objectToRow({
    id: 'help_' + crypto.randomUUID().slice(0, 8), instance_id: r.instanceId, phone: r.phone, kind: r.kind,
    problem: r.problem.slice(0, 300), meters: r.meters, created_at: new Date().toISOString(),
  }, cols));
}

/** Requests made after `sinceMs`, the newest first. */
export async function listHelpRequests(gw: SheetsGateway, sinceMs: number): Promise<HelpRequest[]> {
  return rowsToObjects(await gw.readTab(TAB).catch(() => [] as string[][]))
    .filter((o) => (o.id ?? '').trim() && Date.parse(o.created_at ?? '') >= sinceMs)
    .map((o) => ({ id: o.id, instanceId: (o.instance_id ?? '').trim(), phone: normalizePhone(o.phone ?? ''), kind: (o.kind ?? '').trim(), problem: (o.problem ?? '').trim(), meters: (o.meters ?? '').trim(), at: (o.created_at ?? '').trim() }))
    .sort((a, b) => b.at.localeCompare(a.at));
}
