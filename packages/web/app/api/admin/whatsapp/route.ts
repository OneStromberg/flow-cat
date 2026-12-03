import { getGateway } from '../../../../lib/sheets';
import { requireAdmin } from '../../../../lib/session';
import { parseWaAdminBody } from '../../../../lib/wa-admin';
import { addListenedPerson, setWaListen, setWaNote, findWorker, setWaGroup, removeWaGroup, listWaGroups, setWaSend } from '@scourage/worklog-core';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Who Roma's WhatsApp listener reads: add by number (creates the person if new), remove, toggle. Admins only. */
export async function POST(req: Request) {
  const admin = await requireAdmin();
  if (!admin) return Response.json({ error: 'unauthorized' }, { status: 401 });
  const a = parseWaAdminBody(await req.json().catch(() => null));
  if ('error' in a) return Response.json(a, { status: 400 });
  const gw = getGateway();
  const by = admin.name || admin.phone;
  if (a.action === 'send') { await setWaSend(gw, a.on, by); return Response.json({ ok: true }); }
  if (a.action === 'group_add') return Response.json({ ok: await setWaGroup(gw, a, by) });
  if (a.action === 'group_note') {
    const g = (await listWaGroups(gw)).find((x) => x.jid === a.jid);
    return g ? Response.json({ ok: await setWaGroup(gw, { jid: g.jid, name: g.name, note: a.note }, by) }) : Response.json({ error: 'not_found' }, { status: 404 });
  }
  if (a.action === 'group_remove') return (await removeWaGroup(gw, a.jid)) ? Response.json({ ok: true }) : Response.json({ error: 'not_found' }, { status: 404 });
  if (a.action === 'add') {
    if (!(await findWorker(gw, a.phone)) && !a.name) return Response.json({ error: 'need_name' }, { status: 400 });
    const r = await addListenedPerson(gw, { phone: a.phone, name: a.name, role: a.role, note: a.note }, by);
    return r.ok ? Response.json(r) : Response.json({ error: r.reason }, { status: 400 });
  }
  if (a.action === 'note') {
    return (await setWaNote(gw, a.phone, a.note)) ? Response.json({ ok: true }) : Response.json({ error: 'not_found' }, { status: 404 });
  }
  const ok = await setWaListen(gw, a.phone, a.action === 'toggle' ? a.on : false, by);
  return ok ? Response.json({ ok: true }) : Response.json({ error: 'not_found' }, { status: 404 });
}
