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
 * Actions the Hermes agent proposes. Hermes never changes data itself: it proposes, FlowCat posts ONE card with
 * ✅/❌ to the managers' group (for one or many people), and a manager's tap runs it (api/telegram/webhook).
 */
export const AGENT_KINDS = ['invite_to_app', 'remind_confirm', 'assign_shift'] as const;
export type AgentKind = (typeof AGENT_KINDS)[number];
export interface Target { phone: string; instanceId?: string }

const TAB = 'AgentActions';
const COLS = ['id', 'kind', 'phone', 'instance_id', 'reason', 'status', 'created_at', 'decided_by', 'decided_at', 'result', 'targets'];
const MAX_TARGETS = 30;

const TITLE: Record<AgentKind, string> = {
  invite_to_app: '📨 Пригласить в приложение',
  remind_confirm: '🔔 Напомнить подтвердить смену',
  assign_shift: '➕ Назначить на смену',
};

interface Checked { worker: Worker; shift?: ShiftInstance; line: string }

/** Is the action still valid for this person right now? Run when proposing and again at tap time. */
async function check(gw: SheetsGateway, kind: AgentKind, t: Target, all: ShiftInstance[]): Promise<Checked | string> {
  const worker = await findWorker(gw, t.phone);
  if (!worker) return `${t.phone}: работник не найден`;
  const who = `${iso(worker.name || worker.phone)} (${toE164(worker.phone)})`;
  if (kind === 'invite_to_app') return { worker, line: who };

  const shift = all.find((i) => i.id === t.instanceId);
  if (!shift || shift.status === 'cancelled') return `${worker.name}: смена не найдена или отменена`;
  const mine = await listAssignments(gw, { employeePhone: worker.phone });
  const assigned = mine.some((a) => a.instanceId === shift.id);
  if (kind === 'remind_confirm') {
    if (!assigned) return `${worker.name}: не назначен(а) на эту смену`;
    return { worker, shift, line: `${who} — ${iso(shiftLine(shift))}` };
  }
  if (assigned) return `${worker.name}: уже назначен(а) на эту смену`;
  const ids = new Set(mine.map((a) => a.instanceId));
  const clash = all.find((i) => ids.has(i.id) && i.status !== 'cancelled' && instancesOverlap(i, shift));
  if (clash) return `${worker.name}: пересекается с другой сменой (${shiftLine(clash)})`;
  return { worker, shift, line: `${who} → ${iso(shiftLine(shift))}` };
}

async function rows(gw: SheetsGateway) {
  const raw = await gw.readTab(TAB);
  if (!raw.length || COLS.some((c) => !raw[0].includes(c))) await gw.writeHeaderRow(TAB, COLS);
  return rowsToObjects(raw.length ? [COLS, ...raw.slice(1)] : []);
}

const allInstances = (gw: SheetsGateway) => listInstances(gw, { from: '0000-01-01', to: '9999-12-31' });

function targetsOf(o: Record<string, string>): Target[] {
  try { if (o.targets) return JSON.parse(o.targets) as Target[]; } catch { /* old single-person row */ }
  return [{ phone: o.phone, instanceId: o.instance_id || undefined }];
}

export function agentButtons(id: string, n: number) {
  return { inline_keyboard: [[{ text: n > 1 ? `✅ Да, всем ${n}` : '✅ Да', callback_data: `agent_ok:${id}` }, { text: '❌ Нет', callback_data: `agent_no:${id}` }]] };
}

/** One card for all valid targets; invalid ones are returned so the agent can tell the managers why. */
export async function proposeAction(
  gw: SheetsGateway,
  input: { kind: string; targets: Target[]; reason: string },
): Promise<{ ok: true; id: string; proposed: number; skipped: string[] } | { ok: false; error: string; skipped?: string[] }> {
  if (!(AGENT_KINDS as readonly string[]).includes(input.kind)) return { ok: false, error: `kind must be one of ${AGENT_KINDS.join(', ')}` };
  const kind = input.kind as AgentKind;
  if (!input.targets.length || input.targets.length > MAX_TARGETS) return { ok: false, error: `targets: 1..${MAX_TARGETS} people` };
  if (kind !== 'invite_to_app' && input.targets.some((t) => !t.instanceId)) return { ok: false, error: 'instance_id is required for every target of this kind' };
  const all = await allInstances(gw);
  const ok: Array<{ t: Target; c: Checked }> = [];
  const skipped: string[] = [];
  const seen = new Set<string>();
  for (const raw of input.targets) {
    const t = { phone: normalizePhone(raw.phone), instanceId: raw.instanceId };
    const key = `${t.phone}|${t.instanceId ?? ''}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const c = await check(gw, kind, t, all);
    if (typeof c === 'string') skipped.push(c);
    else ok.push({ t: { phone: c.worker.phone, instanceId: t.instanceId }, c });
  }
  if (!ok.length) return { ok: false, error: 'nobody left to propose', skipped };
  await rows(gw);
  const id = randomBytes(6).toString('hex');
  const reason = input.reason.trim().slice(0, 500);
  const targets = ok.map((x) => x.t);
  await gw.appendRow(TAB, COLS.map((k) => ({
    id, kind, phone: targets[0].phone, instance_id: targets[0].instanceId ?? '', reason, status: 'pending',
    created_at: new Date().toISOString(), targets: JSON.stringify(targets),
  } as Record<string, string>)[k] ?? ''));
  const admins = (await listWorkers(gw)).filter((w) => w.admin);
  const list = ok.map((x) => `• ${x.c.line}`).join('\n');
  await tellManagers(gw, admins, () => `🤖 Hermes предлагает:\n${TITLE[kind]}${ok.length > 1 ? ` (${ok.length})` : ''}:\n${list}${reason ? `\n\nПочему: ${reason}` : ''}`, { replyMarkup: agentButtons(id, ok.length) });
  return { ok: true, id, proposed: ok.length, skipped };
}

/** A manager tapped ✅/❌ on a proposal card. Returns the short pop-up text and the line to put on the card. */
export async function decideAction(gw: SheetsGateway, id: string, approve: boolean, by: string, origin: string): Promise<{ popup: string; cardNote: string }> {
  const all = await rows(gw);
  const i = all.findIndex((o) => o.id === id);
  if (i < 0) return { popup: 'Предложение не найдено', cardNote: '' };
  const a = all[i];
  if (a.status !== 'pending') return { popup: `Уже решено: ${a.status === 'done' ? 'выполнено' : 'отклонено'}`, cardNote: '' };
  if (!(await gw.tryClaim(`agent|${id}`, 10 * 60_000))) return { popup: 'Уже выполняется', cardNote: '' };

  const save = (status: string, result: string) =>
    gw.updateRow(TAB, i + 2, COLS.map((k) => ({ ...a, status, decided_by: by, decided_at: new Date().toISOString(), result } as Record<string, string>)[k] ?? ''));
  const admins = (await listWorkers(gw)).filter((w) => w.admin);
  const say = (text: string) => tellManagers(gw, admins, () => text);

  if (!approve) {
    await save('rejected', '');
    return { popup: '❌ Отклонено', cardNote: `❌ Отклонено (${by})` };
  }
  const kind = a.kind as AgentKind;
  const inst = await allInstances(gw);
  const links: string[] = [];
  const done: string[] = [];
  const failed: string[] = [];
  for (const t of targetsOf(a)) {
    const c = await check(gw, kind, t, inst);
    if (typeof c === 'string') { failed.push(c); continue; }
    const name = c.worker.name || c.worker.phone;
    if (kind === 'invite_to_app') {
      const inv = await inviteToApp(gw, c.worker.phone);
      if (!inv.ok) failed.push(`${name}: ${inv.reason === 'uses_app' ? 'уже пользуется приложением' : 'не найден(а)'}`);
      else links.push(`• ${iso(name)} (${toE164(c.worker.phone)}): ${appUrl(`/join/${inv.code}`) || `${origin}/join/${inv.code}`}`);
    } else if (kind === 'remind_confirm') {
      const s = c.shift!;
      const via = await notifyPhone(gw, c.worker, tf('alert.confirmTomorrow', resolveLang(c.worker.lang), { location: s.location, time: `${s.start}–${s.end}` }), { url: '/app/checkin', urgent: true });
      if (via === 'none') failed.push(`${name}: нет уведомлений — позвоните ${toE164(c.worker.phone)}`);
      else done.push(name);
    } else {
      await assignManual(gw, c.shift!.id, c.worker.phone, `hermes/${by}`);
      done.push(`${name} → ${shiftLine(c.shift!)}`);
    }
  }
  const parts: string[] = [];
  if (links.length) parts.push(`📨 Приглашения (${links.length}) — перешлите каждому:\n${links.join('\n')}`);
  if (done.length) parts.push(kind === 'remind_confirm' ? `🔔 Напомнили: ${done.join(', ')}` : `➕ Назначены: ${done.join('; ')}`);
  if (failed.length) parts.push(`⚠️ Не выполнено (${failed.length}):\n${failed.map((f) => `• ${f}`).join('\n')}`);
  const result = parts.join('\n\n') || 'Нечего выполнять';
  await say(`${result}\n(решение: ${by})`);
  const okCount = links.length + done.length;
  await save(okCount ? 'done' : 'rejected', result.slice(0, 2000));
  const note = `✅ Выполнено (${by}): ${okCount}${failed.length ? `, не удалось: ${failed.length}` : ''}`;
  return { popup: note, cardNote: note };
}
