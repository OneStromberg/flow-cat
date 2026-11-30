import { getGateway } from '../../../../../lib/sheets';
import { setInvitePassword } from '@scourage/worklog-core';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Invitation step 2: the teudat zeut typed here becomes the worker's password. Only works once per invite. */
export async function POST(req: Request, { params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const body = await req.json().catch(() => null);
  const tz = typeof body?.teudatZeut === 'string' ? body.teudatZeut : '';
  try {
    const r = await setInvitePassword(getGateway(), code, tz);
    if (r.ok) return Response.json({ ok: true });
    return Response.json({ reason: r.reason }, { status: r.reason === 'not_found' ? 404 : 400 });
  } catch (err) {
    console.error('join password failed:', err);
    return Response.json({ reason: 'error' }, { status: 503 });
  }
}
