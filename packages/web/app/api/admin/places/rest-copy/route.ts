import { getGateway } from '../../../../../lib/sheets';
import { requireAdmin } from '../../../../../lib/session';
import { copyPlaceRest } from '@scourage/worklog-core';

export const runtime = 'nodejs';

/** Copies one place's saved Shabbat/holiday setting to other places. Admin only: it changes what is paid. */
export async function POST(req: Request) {
  const admin = await requireAdmin();
  if (!admin) return Response.json({ error: 'unauthorized' }, { status: 401 });

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: 'bad json' }, { status: 400 });
  }
  const b = (body ?? {}) as Record<string, unknown>;
  const from = typeof b.from === 'string' ? b.from : '';
  const to = Array.isArray(b.to) ? b.to.filter((x): x is string => typeof x === 'string') : [];
  if (!from) return Response.json({ error: 'from required' }, { status: 400 });

  try {
    const r = await copyPlaceRest(getGateway(), from, to, { includeDays: b.includeDays === true });
    if (!r.ok) return Response.json({ error: r.error }, { status: 400 });
    return Response.json({ ok: true, updated: r.updated });
  } catch (err) {
    console.error('copy place rest failed:', err);
    return Response.json({ error: 'save failed' }, { status: 503 });
  }
}
