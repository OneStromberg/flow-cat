import type { SheetsGateway } from '@scourage/sheets-helper';
import { setShiftConfirmation, listInstances, listAssignments, listWorkers, toE164, todayISO, type Worker } from '@scourage/worklog-core';
import { COMPANY_TZ } from './sheets';
import { tellManagers } from './tell-managers';

/** Worker answers "coming to this shift?" — from the tomorrow card, a push button or a Telegram button. "No" — and a change back to "yes" — tell the group. */
export async function confirmShift(gw: SheetsGateway, worker: Worker, instanceId: string, answer: 'yes' | 'no'): Promise<'ok' | 'not_found' | 'not_assigned'> {
  const today = todayISO(COMPANY_TZ);
  const inst = (await listInstances(gw, { from: today, to: '9999-12-31' })).find((i) => i.id === instanceId);
  if (!inst || inst.status === 'cancelled') return 'not_found';
  const before = (await listAssignments(gw, { instanceId })).find((a) => a.employeePhone === worker.phone)?.confirmed ?? '';
  if (!(await setShiftConfirmation(gw, instanceId, worker.phone, answer))) return 'not_assigned';

  if (answer === 'no' || before === 'no') {
    const when = `${inst.date.slice(8, 10)}.${inst.date.slice(5, 7)} ${inst.start}–${inst.end}`;
    const who = `${worker.name || worker.phone} (${toE164(worker.phone)})`;
    await tellManagers(gw, (await listWorkers(gw)).filter((w) => w.admin), () => answer === 'no'
      ? `❌ ${who} не сможет прийти: ${inst.location}, ${when}. Нужна замена.`
      : `👍 ${who} всё-таки придёт: ${inst.location}, ${when}.`);
  }
  return 'ok';
}
