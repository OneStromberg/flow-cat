import { randomBytes } from 'node:crypto';
import { rowsToObjects, type SheetsGateway } from '@scourage/sheets-helper';
import {
  findWorker, listWorkers, listInstances, listAssignments, assignManual, inviteToApp, instancesOverlap, normalizePhone, toE164,
  type ShiftInstance, type Worker,
} from '@scourage/worklog-core';
import { tellManagers, iso } from '../tell-managers';
import { notifyPhone } from '../push';
import { appUrl } from '../telegram';
import { tf, resolveLang } from '../i18n/strings';
import { shiftLine } from '../call-day-off';

/**
 * Actions the Hermes agent proposes. Hermes never changes data itself: it proposes, FlowCat posts a card with
 * ✅/❌ to the managers' group, and a manager's tap runs it (api/telegram/webhook, agent_ok / agent_no).
 */
export const AGENT_KINDS = ['invite_to_app', 'remind_confirm', 'assign_shift'] as const;
export type AgentKind = (typeof AGENT_KINDS)[number];

const TAB = 'AgentActions';
const COLS = ['id', 'kind', 'phone', 'instance_id', 'reason', 'status', 'created_at', 'decided_by', 'decided_at', 'result'];

interface Checked { worker: Worker; shift?: ShiftInstance; what: string }

/** Is the action still valid right now? Run when proposing and again at tap time (data may have changed). */
async function check(gw: SheetsGateway, kind: AgentKind, phone: string, instanceId: string): Promise<Checked | string> {
  const worker = await findWorker(gw, phone);
  if (!worker) return 'Работник не найден';
  const who = `${iso(worker.name || worker.phone)} (${toE164(worker.phone)})`;
  if (kind === 'invite_to_app') return { worker, what: `📨 Пригласить в приложение: ${who}` };

  const all = await listInstances(gw, { from: '0000-01-01', to: '9999-12-31' });
  const shift = all.find((i) => i.id === instanceId);
  if (!shift || shift.status === 'cancelled') return 'Смена не найдена или отменена';
  const mine = await listAssignments(gw, { employeePhone: worker.phone });
  const assigned = mine.some((a) => a.instanceId === shift.id);
  if (kind === 'remind_confirm') {
    if (!assigned) return 'Работник не назначен на эту смену';
    return { worker, shift, what: `🔔 Напомнить подтвердить смену: ${who} — ${iso(shiftLine(shift))}` };
  }
  if (assigned) return 'Уже назначен(а) на эту смену';
  const ids = new Set(mine.map((a) => a.instanceId));
  const clash = all.find((i) => ids.has(i.id) && i.status !== 'cancelled' && instancesOverlap(i, shift));
  if (clash) return `Пересекается с другой сменой: ${shiftLine(clash)}`;
  return { worker, shift, what: `➕ Назначить ${who} на смену ${iso(shiftLine(shift))}` };
}

async function rows(gw: SheetsGateway) {
  const raw = await gw.readTab(TAB);
  if (!raw.length) await gw.writeHeaderRow(TAB, COLS);
  return rowsToObjects(raw);
}

export function agentButtons(id: string) {
  return { inline_keyboard: [[{ text: '✅ Да', callback_data: `agent_ok:${id}` }, { text: '❌ Нет', callback_data: `agent_no:${id}` }]] };
}

export async function proposeAction(
  gw: SheetsGateway,
  input: { kind: string; phone: string; instanceId?: string; reason: string },
): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  if (!(AGENT_KINDS as readonly string[]).includes(input.kind)) return { ok: false, error: `kind must be one of ${AGENT_KINDS.join(', ')}` };
  const kind = input.kind as AgentKind;
  if (kind !== 'invite_to_app' && !input.instanceId) return { ok: false, error: 'instance_id is required for this kind' };
  const c = await check(gw, kind, normalizePhone(input.phone), input.instanceId ?? '');
  if (typeof c === 'string') return { ok: false, error: c };
  await rows(gw);
  const id = randomBytes(6).toString('hex');
  const reason = input.reason.trim().slice(0, 500);
  await gw.appendRow(TAB, [id, kind, c.worker.phone, input.instanceId ?? '', reason, 'pending', new Date().toISOString(), '', '', '']);
  const admins = (await listWorkers(gw)).filter((w) => w.admin);
  await tellManagers(gw, admins, () => `🤖 Hermes предлагает:\n${c.what}${reason ? `\n\nПочему: ${reason}` : ''}`, { replyMarkup: agentButtons(id) });
  return { ok: true, id };
}

/** A manager tapped ✅/❌ on a proposal card. Returns the short text for the tap's pop-up. */
export async function decideAction(gw: SheetsGateway, id: string, approve: boolean, by: string, origin: string): Promise<string> {
  const all = await rows(gw);
  const i = all.findIndex((o) => o.id === id);
  if (i < 0) return 'Предложение не найдено';
  const a = all[i];
  if (a.status !== 'pending') return `Уже решено: ${a.status === 'done' ? 'выполнено' : 'отклонено'}`;
  if (!(await gw.tryClaim(`agent|${id}`, 10 * 60_000))) return 'Уже выполняется';

  const save = (status: string, result: string) =>
    gw.updateRow(TAB, i + 2, COLS.map((k) => ({ ...a, status, decided_by: by, decided_at: new Date().toISOString(), result } as Record<string, string>)[k] ?? ''));
  const admins = (await listWorkers(gw)).filter((w) => w.admin);
  const say = (text: string) => tellManagers(gw, admins, () => text);

  if (!approve) {
    await save('rejected', '');
    return '❌ Отклонено';
  }
  const kind = a.kind as AgentKind;
  const c = await check(gw, kind, a.phone, a.instance_id);
  if (typeof c === 'string') {
    await save('rejected', c);
    return `Нельзя выполнить: ${c}`;
  }
  const name = c.worker.name || c.worker.phone;
  let result: string;
  if (kind === 'invite_to_app') {
    const inv = await inviteToApp(gw, c.worker.phone);
    if (!inv.ok) result = inv.reason === 'uses_app' ? `${name} уже пользуется приложением` : 'Работник не найден';
    else {
      result = `📨 Приглашение для ${iso(name)} (${toE164(c.worker.phone)}):\n${appUrl(`/join/${inv.code}`) || `${origin}/join/${inv.code}`}\nПерешлите эту ссылку работнику.`;
      await say(result);
    }
  } else if (kind === 'remind_confirm') {
    const s = c.shift!;
    const via = await notifyPhone(gw, c.worker, tf('alert.confirmTomorrow', resolveLang(c.worker.lang), { location: s.location, time: `${s.start}–${s.end}` }), { url: '/app/checkin', urgent: true });
    result = via === 'none' ? `У ${name} нет уведомлений — позвоните: ${toE164(c.worker.phone)}` : `🔔 Напоминание отправлено: ${name}`;
    if (via === 'none') await say(`📞 ${result}`);
  } else {
    await assignManual(gw, c.shift!.id, c.worker.phone, `hermes/${by}`);
    result = `➕ ${name} назначен(а): ${shiftLine(c.shift!)}`;
    await say(`${result} (решение: ${by})`);
  }
  await save('done', result);
  return result.split('\n')[0].slice(0, 190);
}
