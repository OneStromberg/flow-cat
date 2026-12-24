import 'server-only';
import type { SheetsGateway } from '@scourage/sheets-helper';
import {
  decideCallDayOff, coverCandidates, listWorkers, listAssignments, listInstances, listLeave,
  type ShiftInstance, type Worker,
} from '@scourage/worklog-core';
import { sendTelegram, sendOfferToChatIds } from './telegram';
import { notifyRecipients } from './push';
import { heldTesters } from './v2/held';

const ddmm = (iso: string) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}`;
export const shiftLine = (i: ShiftInstance) => `${i.location} ${ddmm(i.date)} ${i.start}–${i.end}`;

export function datesLine(dates: string[]): string {
  return dates.map(ddmm).join(', ');
}

/** Telegram buttons on a day-off call card. callback_data ≤ 64 bytes: prefix + 36-char call id. */
export function dayOffButtons(callId: string) {
  return {
    inline_keyboard: [[
      { text: '✅ Одобрить выходной', callback_data: `dayoff_ok:${callId}` },
      { text: '❌ Отклонить', callback_data: `dayoff_no:${callId}` },
    ]],
  };
}

/** Where manager-facing messages go: the calls group if configured, else every admin. */
export async function tellManagers(gw: SheetsGateway, text: string, workers?: Worker[]): Promise<void> {
  const testers = heldTesters();
  if (testers) return void (await notifyRecipients(gw, testers, () => text, { title: 'FlowCat' }));
  const group = process.env.TELEGRAM_CALLS_CHAT_ID?.trim();
  if (group) return sendTelegram(group, text);
  const admins = (workers ?? (await listWorkers(gw))).filter((w) => w.admin);
  await notifyRecipients(gw, admins, () => text, { title: 'FlowCat', url: '/admin/calls' });
}

/**
 * Manager decided a phone day-off request (Telegram button or admin Leave page).
 * Approve: worker off those shifts, each freed shift offered to eligible workers. Always reports back.
 */
export async function applyCallDayOffDecision(gw: SheetsGateway, callId: string, approve: boolean, by: string): Promise<string> {
  const d = await decideCallDayOff(gw, callId, approve);
  if (!d.ok) return d.reason === 'already_decided' ? 'Уже решено' : 'Заявка не найдена';

  const workers = await listWorkers(gw);
  const worker = workers.find((w) => w.phone === d.phone);
  const name = worker?.name || d.phone;
  if (worker?.telegramChatId) {
    await sendTelegram(worker.telegramChatId, approve ? `✅ Выходной одобрен: ${datesLine(d.dates)}` : `❌ Выходной не одобрен: ${datesLine(d.dates)}. Свяжитесь с менеджером.`);
  }
  if (!approve) {
    await tellManagers(gw, `❌ ${by} отклонил выходной: ${name}, ${datesLine(d.dates)}`, workers);
    return 'Отклонено';
  }

  const lines = [`✅ ${by} одобрил выходной: ${name}, ${datesLine(d.dates)}`];
  if (!d.covers.length) lines.push('Смен на эти дни не было.');
  if (d.covers.length) {
    const dates = d.covers.map((c) => c.instance.date).sort();
    const [assignments, instances, leaves] = await Promise.all([
      listAssignments(gw),
      listInstances(gw, { from: dates[0], to: dates[dates.length - 1] }),
      listLeave(gw, { status: 'approved' }),
    ]);
    const instancesById = new Map(instances.map((i) => [i.id, i]));
    for (const { cover, instance } of d.covers) {
      const candidates = coverCandidates(workers, instance, { excludePhone: d.phone, assignments, instancesById, approvedLeaves: leaves });
      const sent = await sendOfferToChatIds(
        candidates.map((w) => (w.telegramChatId ?? '').trim()),
        `🆘 Нужна замена\n📍 ${instance.location}\n📅 ${ddmm(instance.date)} ${instance.start}–${instance.end}`,
        { inline_keyboard: [[{ text: '✅ Беру смену', callback_data: `cover:${cover.id}` }]] },
      );
      lines.push(`🔄 Снят со смены ${shiftLine(instance)} — предложено ${sent} работникам${sent ? '' : ' ⚠️ некому предложить, назначь вручную'}`);
    }
  }
  await tellManagers(gw, lines.join('\n'), workers);
  return 'Одобрено';
}
