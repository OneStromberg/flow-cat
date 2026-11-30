import { getGateway } from '../../../lib/sheets';
import { requireWorker } from '../../../lib/session';
import { tellManagers } from '../../../lib/tell-managers';
import { setOnboardingStep, listWorkers, toE164 } from '@scourage/worklog-core';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** In-app onboarding: { step: 'profile_done', name } → { step: 'done' } (finish), or { step: 'help', at } for the help button. */
export async function POST(req: Request) {
  const worker = await requireWorker();
  if (!worker || !worker.active) return Response.json({ error: 'unauthorized' }, { status: 401 });
  if (!worker.onboarding) return Response.json({ ok: true, already: true });
  const b = await req.json().catch(() => null);
  const gw = getGateway();
  const admins = () => listWorkers(gw).then((ws) => ws.filter((w) => w.admin));
  const who = `${worker.name || 'Новый работник'} (${toE164(worker.phone)})`;

  if (b?.step === 'help') {
    if (await gw.tryClaim(`joinhelp|app|${worker.phone}`, 10 * 60_000)) {
      const at = b.at === 'notify' ? 'уведомления/Telegram' : 'анкета';
      await tellManagers(gw, await admins(), () => `🆘 ${who} не может пройти регистрацию в приложении: ${at}. Позвоните ему/ей.`);
    }
    return Response.json({ ok: true });
  }
  if (b?.step === 'profile_done') {
    const name = typeof b.name === 'string' ? b.name.trim().slice(0, 80) : '';
    await setOnboardingStep(gw, worker.phone, 'profile_done', { name });
    return Response.json({ ok: true });
  }
  if (b?.step === 'done' && worker.onboarding === 'profile_done') {
    await setOnboardingStep(gw, worker.phone, '');
    await tellManagers(gw, await admins(), () => `✅ ${who} завершил(а) регистрацию в FlowCat`);
    return Response.json({ ok: true });
  }
  return Response.json({ error: 'bad step' }, { status: 400 });
}
