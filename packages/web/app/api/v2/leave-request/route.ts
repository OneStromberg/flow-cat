import { addLeave, listLeave, listWorkers, todayISO, toE164 } from '@scourage/worklog-core';
import { getGateway, COMPANY_TZ } from '../../../../lib/sheets';
import { requireWorker } from '../../../../lib/session';
import { tellManagers, iso } from '../../../../lib/tell-managers';
import { isDate, str } from '../../../../lib/v2/api';
import { v2Route } from '../../../../lib/v2/gate';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const ddmm = (d: string) => `${d.slice(8)}.${d.slice(5, 7)}`;

/** A guard's own days off: what they asked for and what was decided. */
export const GET = v2Route(async () => {
  const worker = (await requireWorker())!, today = todayISO(COMPANY_TZ);
  const mine = (await listLeave(getGateway(), { employeePhone: worker.phone })).filter((l) => l.to >= today);
  return Response.json({ today, leaves: mine.sort((a, b) => a.from.localeCompare(b.from)).map(({ id, from, to, status, reason }) => ({ id, from, to, status, reason })) });
});

/** Asks for days off. It waits for a manager, in Today. */
export const POST = v2Route(async (req) => {
  const worker = (await requireWorker())!;
  const b = ((await req.json().catch(() => null)) ?? {}) as Record<string, unknown>;
  const from = str(b.from), to = str(b.to), reason = str(b.reason).slice(0, 200);
  if (!isDate(from) || !isDate(to) || from > to || from < todayISO(COMPANY_TZ)) return Response.json({ error: 'dates' }, { status: 400 });
  try {
    const gw = getGateway();
    const clash = (await listLeave(gw, { employeePhone: worker.phone, from, to })).some((l) => l.status === 'pending' || l.status === 'approved');
    if (clash) return Response.json({ error: 'exists' }, { status: 409 });
    const r = await addLeave(gw, { employeePhone: worker.phone, type: 'other', from, to, reason, createdBy: worker.phone });
    if (!r.ok) return Response.json({ error: 'dates' }, { status: 400 });
    await tellManagers(gw, (await listWorkers(gw)).filter((w) => w.admin),
      () => `🏖 ${iso(worker.name || worker.phone)} (${toE164(worker.phone)}) просит выходные: ${ddmm(from)}${to === from ? '' : `–${ddmm(to)}`}${reason ? `\n«${iso(reason)}»` : ''}`, { url: '/admin/leave' });
    return Response.json({ ok: true });
  } catch (err) {
    console.error('leave request failed:', err);
    return Response.json({ error: 'server error' }, { status: 503 });
  }
});
