import { getGateway } from '../../../../../lib/sheets';
import { requireManagerOrAdmin } from '../../../../../lib/session';
import { setPlaceBriefing, validateBriefing } from '@scourage/worklog-core';

export const runtime = 'nodejs';

/** Saves the site briefing (text, photo list, video link) of one place. */
export async function PUT(req: Request) {
  const admin = await requireManagerOrAdmin();
  if (!admin) return Response.json({ error: 'unauthorized' }, { status: 401 });

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: 'bad json' }, { status: 400 });
  }
  const b = (body ?? {}) as Record<string, unknown>;
  const place = typeof b.place === 'string' ? b.place : '';
  if (!place) return Response.json({ error: 'place required' }, { status: 400 });

  const checked = validateBriefing(b.briefing);
  if (!checked.ok) return Response.json({ errors: checked.errors }, { status: 400 });

  try {
    const r = await setPlaceBriefing(getGateway(), place, checked.value);
    if (!r.ok) return Response.json({ error: r.error }, { status: 404 });
    return Response.json({ ok: true });
  } catch (err) {
    console.error('save briefing failed:', err);
    return Response.json({ error: 'save failed' }, { status: 503 });
  }
}
