import { getGateway } from '../../../../lib/sheets';
import { requireWorker } from '../../../../lib/session';
import { confirmShift } from '../../../../lib/shift-confirm';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Worker answers "coming to this shift?" (tomorrow card on the check-in screen, or a push-notification button). */
export async function POST(req: Request) {
  const worker = await requireWorker();
  if (!worker || !worker.active) return Response.json({ error: 'unauthorized' }, { status: 401 });
  const b = await req.json().catch(() => null);
  const instanceId = typeof b?.instanceId === 'string' ? b.instanceId : '';
  const answer = b?.answer === 'yes' ? 'yes' : b?.answer === 'no' ? 'no' : null;
  if (!instanceId || !answer) return Response.json({ error: 'bad request' }, { status: 400 });

  const r = await confirmShift(getGateway(), worker, instanceId, answer);
  if (r === 'not_found') return Response.json({ error: 'shift not found' }, { status: 404 });
  if (r === 'not_assigned') return Response.json({ error: 'not assigned' }, { status: 403 });
  return Response.json({ ok: true });
}
