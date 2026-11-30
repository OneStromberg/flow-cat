import { getGateway } from '../../../../../../lib/sheets';
import { requireManagerOrAdmin } from '../../../../../../lib/session';
import { tellManagers } from '../../../../../../lib/tell-managers';
import { findWorker, listWorkers, toE164 } from '@scourage/worklog-core';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Re-post an unfinished worker's invitation link to the managers' group (SMS later). */
export async function POST(req: Request, { params }: { params: Promise<{ phone: string }> }) {
  if (!(await requireManagerOrAdmin())) return Response.json({ error: 'unauthorized' }, { status: 401 });
  const { phone } = await params;
  const gw = getGateway();
  const w = await findWorker(gw, phone);
  if (!w?.onboarding || !w.inviteCode) return Response.json({ error: 'not invited' }, { status: 400 });
  const link = `${new URL(req.url).origin}/join/${w.inviteCode}`;
  await tellManagers(gw, (await listWorkers(gw)).filter((x) => x.admin), () =>
    `📨 Приглашение для ${w.name || toE164(w.phone)} (${toE164(w.phone)}):\n${link}\nПерешлите эту ссылку работнику.`);
  return Response.json({ ok: true });
}
