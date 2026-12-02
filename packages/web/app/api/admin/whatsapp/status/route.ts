import { getGateway } from '../../../../../lib/sheets';
import { requireAdmin } from '../../../../../lib/session';
import { getWaStatus, listWaListen } from '@scourage/worklog-core';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Polled by Admin → WhatsApp: connection state, QR while waiting for a scan, the listen list. */
export async function GET() {
  if (!(await requireAdmin())) return Response.json({ error: 'unauthorized' }, { status: 401 });
  const gw = getGateway();
  const [s, people] = await Promise.all([getWaStatus(gw), listWaListen(gw)]);
  return Response.json({ state: s.state, qr: s.state === 'qr' ? s.qr : '', updatedAt: s.updatedAt, people });
}
