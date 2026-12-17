import { getGateway } from '../../../../lib/sheets';
import { requireAdmin } from '../../../../lib/session';
import { saveRestWindow, deleteRestWindow } from '@scourage/worklog-core';

export const runtime = 'nodejs';

const str = (v: unknown) => (typeof v === 'string' ? v : '');

async function readBody(req: Request): Promise<Record<string, unknown> | null> {
  try {
    return ((await req.json()) ?? {}) as Record<string, unknown>;
  } catch {
    return null;
  }
}

/** Create or update a Shabbat/holiday window (the weekly one is always the same row). */
export async function POST(req: Request) {
  const admin = await requireAdmin();
  if (!admin) return Response.json({ error: 'unauthorized' }, { status: 401 });
  const b = await readBody(req);
  if (!b) return Response.json({ error: 'bad json' }, { status: 400 });

  try {
    const r = await saveRestWindow(getGateway(), {
      id: str(b.id) || undefined,
      kind: str(b.kind),
      label: str(b.label),
      start: str(b.start),
      end: str(b.end),
      multiplier: str(b.multiplier),
      active: b.active !== false,
    });
    if (!r.ok) return Response.json({ errors: r.errors }, { status: 400 });
    return Response.json({ ok: true, id: r.id });
  } catch (err) {
    console.error('save rest window failed:', err);
    return Response.json({ error: 'save failed' }, { status: 503 });
  }
}

export async function DELETE(req: Request) {
  const admin = await requireAdmin();
  if (!admin) return Response.json({ error: 'unauthorized' }, { status: 401 });
  const b = await readBody(req);
  const id = b ? str(b.id) : '';
  if (!id) return Response.json({ error: 'id required' }, { status: 400 });

  try {
    const ok = await deleteRestWindow(getGateway(), id);
    return ok ? Response.json({ ok: true }) : Response.json({ error: 'Not found' }, { status: 404 });
  } catch (err) {
    console.error('delete rest window failed:', err);
    return Response.json({ error: 'save failed' }, { status: 503 });
  }
}
