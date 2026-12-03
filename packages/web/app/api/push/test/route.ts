import { getGateway } from '../../../../lib/sheets';
import { requireManagerOrAdmin } from '../../../../lib/session';
import { sendPushToPhone } from '../../../../lib/push';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST() {
  const worker = await requireManagerOrAdmin(); // test pushes are a manager tool only
  if (!worker) return Response.json({ error: 'unauthorized' }, { status: 401 });

  const sent = await sendPushToPhone(getGateway(), worker.phone, {
    title: 'FlowCat',
    body: 'Test notification ✓',
    url: '/app',
  });
  return Response.json({ ok: true, sent });
}
