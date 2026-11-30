import { getGateway } from '../../../../../../lib/sheets';
import { requireManagerOrAdmin } from '../../../../../../lib/session';
import { setHoursApprovedUntil } from '@scourage/worklog-core';

export const runtime = 'nodejs';

/** Manager approves a worker's hours up to a date: everything on or before it locks for the worker. */
export async function POST(req: Request, context: { params: Promise<{ phone: string }> }) {
  const admin = await requireManagerOrAdmin();
  if (!admin) return Response.json({ error: 'unauthorized' }, { status: 401 });
  const { phone } = await context.params;
  let date = '';
  try {
    date = String(((await req.json()) ?? {}).date ?? '').trim();
  } catch {
    return Response.json({ error: 'bad json' }, { status: 400 });
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return Response.json({ error: 'date must be YYYY-MM-DD' }, { status: 400 });
  try {
    if (!(await setHoursApprovedUntil(getGateway(), phone, date))) return Response.json({ error: 'not found' }, { status: 404 });
    return Response.json({ ok: true });
  } catch (err) {
    console.error('approve hours failed:', err);
    return Response.json({ error: 'save failed' }, { status: 503 });
  }
}
