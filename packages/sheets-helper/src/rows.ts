import type { RowQuery, SheetsGateway } from './gateway.ts';

export function rowsToObjects(rows: string[][]): Record<string, string>[] {
  if (rows.length === 0) return [];
  const headers = rows[0].map((h) => (h ?? '').toString().trim());
  return rows.slice(1).map((r) => {
    const o: Record<string, string> = {};
    headers.forEach((h, i) => {
      if (h) o[h] = (r[i] ?? '').toString();
    });
    return o;
  });
}

export function objectToRow(obj: Record<string, string>, headers: string[]): string[] {
  return headers.map((h) => obj[h] ?? '');
}

export function matchesQuery(cell: string | undefined, q: RowQuery): boolean {
  const v = (cell ?? '').toString().trim();
  if (q.in) return q.in.includes(v);
  return (q.from === undefined || v >= q.from) && (q.to === undefined || v <= q.to);
}

/** Header + rows matching `q`, read cheaply when the gateway supports it. */
export async function queryRows(gw: SheetsGateway, tab: string, q: RowQuery): Promise<string[][]> {
  if (gw.queryRows) return gw.queryRows(tab, q);
  return filterRows(await gw.readTab(tab), q);
}

export function filterRows(rows: string[][], q: RowQuery): string[][] {
  if (rows.length === 0) return [];
  const i = rows[0].map((h) => (h ?? '').toString().trim()).indexOf(q.col);
  return [rows[0], ...(i < 0 ? [] : rows.slice(1).filter((r) => matchesQuery(r[i], q)))];
}
