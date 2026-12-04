import { getGateway } from '../../../lib/sheets';
import { requireWorker } from '../../../lib/session';
import { tellManagers } from '../../../lib/tell-managers';
import { setOnboardingStep, listWorkers, toE164, updateWorkerCells } from '@scourage/worklog-core';
import { fullName } from '../../../lib/full-name';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * In-app onboarding: { step: 'profile_done', first, last } → { step: 'done' } (finish), or { step: 'help', at } for the help button.
 * A registered worker without first name + surname sends { step: 'name', first, last } from the same page.
 */
export async function POST(req: Request) {
  const worker = await requireWorker();
  if (!worker || !worker.active) return Response.json({ error: 'unauthorized' }, { status: 401 });
  const b = await req.json().catch(() => null);
  const gw = getGateway();
  if (b?.step === 'name' || b?.step === 'profile_done') {
    const name = fullName(b.first, b.last);
    if (!name) return Response.json({ error: 'name_required' }, { status: 400 });
    if (b.step === 'name' || !worker.onboarding) {
      await updateWorkerCells(gw, worker.phone, { name });
      return Response.json({ ok: true });
    }
    await setOnboardingStep(gw, worker.phone, 'profile_done', { name });
    return Response.json({ ok: true });
  }
  if (!worker.onboarding) return Response.json({ ok: true, already: true });
  const admins = () => listWorkers(gw).then((ws) => ws.filter((w) => w.admin));
  const who = `${worker.name || 'Новый работник'} (${toE164(worker.phone)})`;

  if (b?.step === 'help') {
    if (await gw.tryClaim(`joinhelp|app|${worker.phone}`, 10 * 60_000)) {
      const at = b.at === 'notify' ? 'уведомления/Telegram' : 'анкета';
      await tellManagers(gw, await admins(), () => `🆘 ${who} не может пройти регистрацию в приложении: ${at}. Позвоните ему/ей.`);
    }
    return Response.json({ ok: true });
  }
  if (b?.step === 'done' && worker.onboarding === 'profile_done') {
    await setOnboardingStep(gw, worker.phone, '');
    await tellManagers(gw, await admins(), () => `✅ ${who} завершил(а) регистрацию в FlowCat`);
    return Response.json({ ok: true });
  }
  return Response.json({ error: 'bad step' }, { status: 400 });
}
