import { getGateway } from '../../../../../../lib/sheets';
import { requireManagerOrAdmin } from '../../../../../../lib/session';
import { tellManagers } from '../../../../../../lib/tell-managers';
import { deliverInvites } from '../../../../../../lib/sms-invite';
import { findWorker, listWorkers, toE164 } from '@scourage/worklog-core';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Send an unfinished worker's invitation again: by SMS, or the link to the managers' group if SMS can't go. */
export async function POST(req: Request, { params }: { params: Promise<{ phone: string }> }) {
  if (!(await requireManagerOrAdmin())) return Response.json({ error: 'unauthorized' }, { status: 401 });
  const { phone } = await params;
  const gw = getGateway();
  const w = await findWorker(gw, phone);
  if (!w?.onboarding || !w.inviteCode) return Response.json({ error: 'not invited' }, { status: 400 });
  const link = `${new URL(req.url).origin}/join/${w.inviteCode}`;
  const text = await deliverInvites(gw, [{ phone: w.phone, name: w.name || toE164(w.phone), lang: w.lang, link }]);
  await tellManagers(gw, (await listWorkers(gw)).filter((x) => x.admin), () => text);
  return Response.json({ ok: true });
}
