import { getGateway } from '../../../../../lib/sheets';
import { tellManagers } from '../../../../../lib/tell-managers';
import { findWorkerByInviteCode, listWorkers, toE164, normalizePhone } from '@scourage/worklog-core';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const STEP: Record<string, string> = { password: 'ввод теудат зеут', install: 'установка приложения', done: 'вход' };

/** "Не получается — сообщить менеджеру" on the invitation page. Once per invite per 10 min. */
export async function POST(req: Request, { params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const body = await req.json().catch(() => null);
  const gw = getGateway();
  const w = await findWorkerByInviteCode(gw, code);
  if (!w) {
    // Broken/old link: the person left a phone number to be called back.
    const phone = normalizePhone(typeof body?.phone === 'string' ? body.phone : '');
    if (!/^\d{9,15}$/.test(phone)) return Response.json({ error: 'phone required' }, { status: 400 });
    if (await gw.tryClaim(`joinhelp|bad|${phone}`, 10 * 60_000)) {
      await tellManagers(gw, (await listWorkers(gw)).filter((x) => x.admin), () =>
        `🆘 Кто-то открыл неработающую ссылку-приглашение (${code.slice(0, 12)}). Просит перезвонить: ${toE164(phone)}`);
    }
    return Response.json({ ok: true });
  }
  if (!(await gw.tryClaim(`joinhelp|${w.inviteCode}`, 10 * 60_000))) return Response.json({ ok: true, repeat: true });
  const step = STEP[String(body?.step ?? '')] ?? 'регистрация';
  await tellManagers(gw, (await listWorkers(gw)).filter((x) => x.admin), () =>
    `🆘 ${w.name || 'Новый работник'} (${toE164(w.phone)}) не может пройти регистрацию: ${step}. Позвоните ему/ей.`);
  return Response.json({ ok: true });
}
