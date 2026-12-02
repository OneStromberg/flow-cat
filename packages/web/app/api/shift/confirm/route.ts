import { getGateway, COMPANY_TZ } from '../../../../lib/sheets';
import { requireWorker } from '../../../../lib/session';
import { tellManagers } from '../../../../lib/tell-managers';
import { setShiftConfirmation, listInstances, listAssignments, listWorkers, toE164, todayISO } from '@scourage/worklog-core';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Worker answers "coming to this shift?" (tomorrow's card on the check-in screen). "No" — and a change back to "yes" — tell the group. */
export async function POST(req: Request) {
  const worker = await requireWorker();
  if (!worker || !worker.active) return Response.json({ error: 'unauthorized' }, { status: 401 });
  const b = await req.json().catch(() => null);
  const instanceId = typeof b?.instanceId === 'string' ? b.instanceId : '';
  const answer = b?.answer === 'yes' ? 'yes' : b?.answer === 'no' ? 'no' : null;
  if (!instanceId || !answer) return Response.json({ error: 'bad request' }, { status: 400 });

  const gw = getGateway();
  const today = todayISO(COMPANY_TZ);
  const inst = (await listInstances(gw, { from: today, to: '9999-12-31' })).find((i) => i.id === instanceId);
  if (!inst || inst.status === 'cancelled') return Response.json({ error: 'shift not found' }, { status: 404 });
  const before = (await listAssignments(gw, { instanceId })).find((a) => a.employeePhone === worker.phone)?.confirmed ?? '';
  if (!(await setShiftConfirmation(gw, instanceId, worker.phone, answer))) return Response.json({ error: 'not assigned' }, { status: 403 });

  if (answer === 'no' || before === 'no') {
    const when = `${inst.date.slice(8, 10)}.${inst.date.slice(5, 7)} ${inst.start}–${inst.end}`;
    const who = `${worker.name || worker.phone} (${toE164(worker.phone)})`;
    await tellManagers(gw, (await listWorkers(gw)).filter((w) => w.admin), () => answer === 'no'
      ? `❌ ${who} не сможет прийти: ${inst.location}, ${when}. Нужна замена.`
      : `👍 ${who} всё-таки придёт: ${inst.location}, ${when}.`);
  }
  return Response.json({ ok: true });
}
