import { timingSafeEqual } from 'node:crypto';
import { getGateway, COMPANY_TZ } from '../../../../lib/sheets';
import { sendWithMarkup } from '../../../../lib/telegram';
import { loadCallerContext } from '../../../../lib/caller-context';
import { loadHoursData } from '../../../../lib/data/worker-hours';
import { fmtHours } from '../../../../lib/i18n/strings';
import { tellManagers, dayOffButtons, datesLine, shiftLine } from '../../../../lib/call-day-off';
import {
  callFromVapiReport, saveCall, listWorkers, matchWorkerPhone, formatCallCard,
  normalizeRequestedDates, createCallDayOff, shiftsOnDates, todayISO,
} from '@scourage/worklog-core';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function sameSecret(a: string, b: string): boolean {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length > 0 && x.length === y.length && timingSafeEqual(x, y);
}

/**
 * Vapi AI call secretary → end-of-call-report. Saves the call (Calls collection), then notifies the
 * calls group (TELEGRAM_CALLS_CHAT_ID) or admins. A day-off request from a known worker also creates
 * pending leave and gets Approve/Deny buttons (see lib/call-day-off). Spam is saved, never notified.
 */
export async function POST(req: Request) {
  if (!sameSecret(req.headers.get('x-vapi-secret') ?? '', process.env.VAPI_WEBHOOK_SECRET ?? '')) {
    return Response.json({ error: 'unauthorized' }, { status: 401 });
  }
  const body = await req.json().catch(() => null);
  const m = body?.message;
  if (m?.type === 'assistant-request') return assistantRequest(m);
  if (m?.type !== 'end-of-call-report') return Response.json({ ok: true, ignored: m?.type ?? null });

  const call = callFromVapiReport(m);
  if (!call.id) return Response.json({ error: 'missing call id' }, { status: 400 });

  const gw = getGateway();
  const workers = await listWorkers(gw);
  call.workerPhone = matchWorkerPhone(call, workers.map((w) => w.phone));
  // A failed save returns 500 so Vapi retries; saveCall dedupes the retry.
  if (!(await saveCall(gw, call))) return Response.json({ ok: true, duplicate: true });
  if (call.isSpam) return Response.json({ ok: true, id: call.id, notified: false });

  const worker = workers.find((w) => w.phone === call.workerPhone);
  const origin = new URL(req.url).origin;
  const lines = [formatCallCard(call, worker?.name ?? '')];
  if (!worker) lines.push('⚠️ Нет в базе работников');
  if (worker) {
    try {
      const [ctx, hours] = await Promise.all([loadCallerContext(gw, worker.phone, COMPANY_TZ), loadHoursData(gw, worker)]);
      const mark = ctx.current_checkin.startsWith('не') ? '❌' : '✅';
      lines.push(`🟢 Сейчас: ${ctx.current_shift ? `${ctx.current_shift} — ${mark} ${ctx.current_checkin}` : 'нет смены'}`);
      lines.push(`➡️ Следующая: ${ctx.next_shift || 'нет в ближайшие 30 дней'}`);
      lines.push(`⏱ Часы: текущий цикл ${fmtHours(hours.openHours, 'ru')}, всего ${fmtHours(hours.openHours + hours.lockedHours, 'ru')}`);
    } catch (err) {
      console.error('vapi webhook worker summary failed:', err); // the card still goes out without it
    }
    lines.push(`🔗 ${origin}/admin/workers/${encodeURIComponent(worker.phone)}`);
  }

  let buttons: { inline_keyboard: Array<Array<Record<string, string>>> } | null = null;
  try {
    if (call.reason === 'day_off_request') {
      const dates = normalizeRequestedDates(call.reasonDetails.requested_dates, todayISO(COMPANY_TZ));
      if (!worker) lines.push('⚠️ Звонивший не найден среди работников — оформи выходной вручную.');
      else if (!dates.length) lines.push('⚠️ Даты не распознаны — уточни у работника.');
      else {
        await createCallDayOff(gw, { callId: call.id, phone: worker.phone, dates, reason: String(call.reasonDetails.day_off_reason ?? call.summary) });
        const shifts = await shiftsOnDates(gw, worker.phone, dates);
        lines.push(`📅 Выходной: ${datesLine(dates)}`);
        lines.push(shifts.length ? `Смены в эти дни:\n${shifts.map((s) => '• ' + shiftLine(s)).join('\n')}` : 'Смен в эти дни нет.');
        buttons = dayOffButtons(call.id);
      }
    }
  } catch (err) {
    console.error('vapi webhook day-off failed:', err);
    lines.push('⚠️ Не удалось создать заявку на выходной — оформи вручную.');
  }

  // Unknown caller: one tap opens Add worker with their number (and name, if Ester got it) filled in.
  const unknownPhone = !worker && (call.callbackNumber || call.callerId);
  if (unknownPhone && !buttons) {
    const q = new URLSearchParams({ phone: unknownPhone, ...(call.callerName ? { name: call.callerName } : {}) });
    buttons = { inline_keyboard: [[
      { text: '✍️ Добавить вручную', url: `${origin}/admin/add?${q}` },
      { text: '📨 Пригласить', callback_data: `invite:${call.id}` }, // handled in api/telegram/webhook
    ]] };
  }

  try {
    const text = lines.join('\n');
    const group = process.env.TELEGRAM_CALLS_CHAT_ID?.trim();
    if (group && buttons) await sendWithMarkup(group, text, buttons);
    else {
      const link = buttons?.inline_keyboard[0][0].url ? `\n✍️ Добавить: ${buttons.inline_keyboard[0][0].url}` : buttons ? `\n➡️ Одобрить: ${origin}/admin/leave` : '';
      await tellManagers(gw, text + link, workers);
    }
  } catch (err) {
    console.error('vapi webhook notify failed:', err); // the call is saved; don't make Vapi retry
  }
  return Response.json({ ok: true, id: call.id, notified: true });
}

/**
 * Incoming call: Vapi asks which assistant to use (the phone number has no assistant, only this server).
 * Vapi drops the call if we don't answer within 7.5 s, so the database lookup gets 4 s and otherwise
 * Ester just answers without caller context.
 */
async function assistantRequest(m: any): Promise<Response> {
  const assistantId = process.env.VAPI_ASSISTANT_ID?.trim();
  if (!assistantId) return Response.json({ error: 'VAPI_ASSISTANT_ID not set' }, { status: 500 });
  const timeout = new Promise<null>((r) => setTimeout(() => r(null), 4000));
  const ctx = await Promise.race([
    loadCallerContext(getGateway(), String(m.call?.customer?.number ?? ''), COMPANY_TZ).catch((err) => {
      console.error('vapi caller context failed:', err);
      return null;
    }),
    timeout,
  ]);
  if (!ctx) return Response.json({ assistantId });
  return Response.json({ assistantId, assistantOverrides: { variableValues: ctx } });
}
