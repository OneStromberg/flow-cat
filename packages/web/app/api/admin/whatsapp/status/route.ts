import { getGateway } from '../../../../../lib/sheets';
import { requireAdmin } from '../../../../../lib/session';
import { getWaStatus, listWaListen, listWaGroups, getWaSend, WA_DAILY_CAP } from '@scourage/worklog-core';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Polled by Admin → WhatsApp: connection state, QR while waiting for a scan, the listen list. */
export async function GET() {
  if (!(await requireAdmin())) return Response.json({ error: 'unauthorized' }, { status: 401 });
  const gw = getGateway();
  const [s, people, groups, send] = await Promise.all([getWaStatus(gw), listWaListen(gw), listWaGroups(gw), getWaSend(gw)]);
  const picked = new Set(groups.map((g) => g.jid));
  // available: Roma's groups not picked yet (for the picker), sorted by name.
  const available = s.groups.filter((g) => !picked.has(g.jid)).sort((a, b) => a.name.localeCompare(b.name, 'ru'));
  return Response.json({ state: s.state, qr: s.state === 'qr' ? s.qr : '', updatedAt: s.updatedAt, people, groups, available, send: { ...send, cap: WA_DAILY_CAP } });
}
