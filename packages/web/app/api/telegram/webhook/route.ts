import { deliverInvites, type InvitePerson } from '../../../../lib/sms-invite';
import { getGateway, COMPANY_TZ } from '../../../../lib/sheets';
import { getSigningKey } from '../../../../lib/session';
import { verifyLinkToken } from '../../../../lib/telegram-link';
import { sendTelegram, answerCallbackQuery, finishCard } from '../../../../lib/telegram';
import { notifyRecipients, notifyPhone } from '../../../../lib/push';
import { t, tf, resolveLang } from '../../../../lib/i18n/strings';
import { confirmShift } from '../../../../lib/shift-confirm';
import { isManagerTap } from '../../../../lib/manager-tap';
import { linkTelegramChat, findWorker, findWorkerByChatId, listTemplates, listPlaces, listWorkers, toE164, claimCover, listCoverRequests, listInstances, listCalls, createInvite, loadReadiness, inviteToApp } from '@scourage/worklog-core';
import { decideAction } from '../../../../lib/agent/actions';
import { isForHermes, forwardToHermes, isTelegramSecret } from '../../../../lib/hermes-forward';
import { applyCallDayOffDecision, tellManagers, shiftLine } from '../../../../lib/call-day-off';
import { isV2Cover, takeCover } from '../../../../lib/v2/cover';
import { asV2 } from '../../../../lib/v2/held';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  if (!isTelegramSecret(req.headers.get('x-telegram-bot-api-secret-token'))) {
    return Response.json({ error: 'unauthorized' }, { status: 401 });
  }
  try {
    const update = await req.json();

    if (update?.callback_query) {
      const cq = update.callback_query;
      const data = String(cq.data ?? '');
      const fromId = String(cq.from?.id ?? '');
      try {
        const gw = getGateway();
        const worker = await findWorkerByChatId(gw, fromId);
        if (data.startsWith('accept:')) {
          const templateId = data.slice('accept:'.length);
          const tpl = (await listTemplates(gw)).find((t) => t.id === templateId);
          const origin = new URL(req.url).origin;
          const cardUrl = `${origin}/admin/workers/${encodeURIComponent(worker?.phone ?? '')}`;
          const label = tpl?.label ? ` — ${tpl.label}` : '';
          const admins = (await listWorkers(gw)).filter((w) => w.admin);
          await notifyRecipients(
            gw,
            admins,
            (lang) => tf('alert.shiftAccepted', lang, {
              location: tpl?.location ?? 'a shift',
              label,
              name: worker?.name ?? 'Someone',
              phone: toE164(worker?.phone ?? ''),
              cardUrl,
            }),
            { url: cardUrl },
          );
          await answerCallbackQuery(cq.id, 'Спасибо! Менеджер свяжется с вами.');
        } else if (data.startsWith('contact:')) {
          const templateId = data.slice('contact:'.length);
          const tpl = (await listTemplates(gw)).find((t) => t.id === templateId);
          const place = tpl ? (await listPlaces(gw)).find((p) => p.name === tpl.location) : undefined;
          await answerCallbackQuery(cq.id, place?.contact ? `Контакт: ${place.contact}` : 'Контакт не указан', true);
        } else if (data.startsWith('dayoff_ok:') || data.startsWith('dayoff_no:')) {
          // Day-off request taken by the AI call secretary; only admins may decide.
          if (!isManagerTap(cq, worker)) {
            await answerCallbackQuery(cq.id, 'Только менеджер может это решить', true);
          } else {
            const result = await applyCallDayOffDecision(gw, data.slice(data.indexOf(':') + 1), data.startsWith('dayoff_ok:'), worker?.name || cq.from?.first_name || 'Менеджер');
            await answerCallbackQuery(cq.id, result);
          }
        } else if (data.startsWith('invite:')) {
          // Unknown caller's call card: create an onboarding invitation and post its link here.
          if (!isManagerTap(cq, worker)) {
            await answerCallbackQuery(cq.id, 'Только менеджер может пригласить', true);
          } else {
            const call = (await listCalls(gw)).find((c) => c.id === data.slice('invite:'.length));
            const phone = call?.callbackNumber || call?.callerId || '';
            const r = call ? await createInvite(gw, { phone, name: call.callerName }) : { ok: false as const, reason: 'invalid_phone' as const };
            if (!r.ok) {
              await answerCallbackQuery(cq.id, !call ? 'Звонок не найден' : r.reason === 'already_worker' ? 'Уже в базе работников' : 'Нет номера телефона у звонка', true);
            } else {
              const link = `${new URL(req.url).origin}/join/${r.code}`;
              await tellManagers(gw, await deliverInvites(gw, [{ phone, name: call?.callerName || '', link }]));
              await answerCallbackQuery(cq.id, 'Приглашение отправлено — подробности в группе');
            }
          }
        } else if (data.startsWith('ready_inv:') || data.startsWith('ready_rem:')) {
          // Readiness card: invite everyone without the app / remind app users to confirm. Status is re-read at press time.
          if (!isManagerTap(cq, worker)) {
            await answerCallbackQuery(cq.id, 'Только менеджер', true);
          } else {
            const date = data.slice(data.indexOf(':') + 1);
            const r = await loadReadiness(gw, date);
            const people = r.shifts.flatMap((s) => s.people.map((p) => ({ ...p, shift: s })));
            if (data.startsWith('ready_inv:')) {
              const origin = new URL(req.url).origin;
              const invites: InvitePerson[] = [];
              const ws = await listWorkers(gw);
              for (const p of people.filter((x) => x.status === 'noapp')) {
                const inv = await inviteToApp(gw, p.phone);
                if (inv.ok) invites.push({ phone: p.phone, name: inv.name || p.name, lang: ws.find((x) => x.phone === p.phone)?.lang, link: `${origin}/join/${inv.code}` });
              }
              if (invites.length) await tellManagers(gw, await deliverInvites(gw, invites));
              await answerCallbackQuery(cq.id, invites.length ? `Приглашений: ${invites.length} — подробности в группе` : 'Все уже в приложении');
            } else {
              let sent = 0;
              const unreachable: string[] = [];
              const ws = await listWorkers(gw);
              for (const p of people.filter((x) => x.status === 'app')) {
                const w = ws.find((x) => x.phone === p.phone);
                const time = `${p.shift.start}–${p.shift.end}`;
                const via = w ? await notifyPhone(gw, w, tf('alert.confirmTomorrow', resolveLang(w.lang), { location: p.shift.location, time }), { url: '/app/checkin?from=tomorrow', urgent: true, confirm: p.shift.instanceId }) : 'none';
                if (via !== 'none') sent++;
                else unreachable.push(`• ${p.name} (${toE164(p.phone)})`);
              }
              // No push and no Telegram: the manager has to call — say who.
              if (unreachable.length) await tellManagers(gw, `📞 Не удалось напомнить (нет уведомлений) — позвоните:\n${unreachable.join('\n')}`);
              await answerCallbackQuery(cq.id, `🔔 Напомнили: ${sent}${unreachable.length ? ` · позвонить: ${unreachable.length}` : ''}`);
            }
          }
        } else if (data.startsWith('cf_yes:') || data.startsWith('cf_no:')) {
          // Worker's own "coming tomorrow?" buttons under the reminder.
          const answer = data.startsWith('cf_yes:') ? 'yes' : 'no';
          const lang = resolveLang(worker?.lang);
          const r = worker?.active ? await confirmShift(gw, worker, data.slice(data.indexOf(':') + 1), answer) : 'not_found';
          if (r === 'ok') {
            const said = t(answer === 'yes' ? 'checkin.confirmedYes' : 'checkin.confirmedNo', lang);
            await answerCallbackQuery(cq.id, said);
            if (cq.message?.message_id) await finishCard(String(cq.message.chat.id), cq.message.message_id, `${cq.message.text ?? ''}\n\n${said}`);
          } else {
            await answerCallbackQuery(cq.id, t('checkin.confirmGone', lang), true);
          }
        } else if (data.startsWith('agent_ok:') || data.startsWith('agent_no:')) {
          // Hermes proposal card: runs only on a manager's tap.
          if (!isManagerTap(cq, worker)) {
            await answerCallbackQuery(cq.id, 'Только менеджер', true);
          } else {
            const by = worker?.name || cq.from?.first_name || 'Менеджер';
            const r = await decideAction(gw, data.slice(data.indexOf(':') + 1), data.startsWith('agent_ok:'), by, new URL(req.url).origin);
            await answerCallbackQuery(cq.id, r.popup.slice(0, 190), true);
            // Decided card: buttons go away, the outcome is written on it.
            if (r.cardNote && cq.message?.message_id) await finishCard(String(cq.message.chat.id), cq.message.message_id, `${cq.message.text ?? ''}\n\n${r.cardNote}`);
          }
        } else if (data.startsWith('remind:')) {
          // Missed check-in alert: a manager pushes a reminder to the late worker.
          if (!isManagerTap(cq, worker)) {
            await answerCallbackQuery(cq.id, 'Только менеджер может отправить напоминание', true);
          } else {
            const target = await findWorker(gw, data.slice('remind:'.length));
            const via = target
              ? await notifyPhone(gw, target, tf('alert.workerRemind', resolveLang(target.lang), {}), { url: '/app/checkin', urgent: true })
              : 'none';
            const who = target?.name || data.slice('remind:'.length);
            if (via === 'none') {
              // A pop-up can't hold a tappable number, so the explanation goes to the group.
              await tellManagers(gw, `📵 Напомнить ${who} не получилось: у работника нет приложения FlowCat с уведомлениями и не подключён Telegram — FlowCat некуда отправить напоминание.\n📞 Позвоните: ${toE164(target?.phone ?? data.slice('remind:'.length))}`);
              await answerCallbackQuery(cq.id, 'Не дошло — подробности в группе');
            } else {
              await answerCallbackQuery(cq.id, `🔔 Напоминание отправлено: ${who} (${via === 'push' ? 'уведомление' : via === 'telegram' ? 'Telegram' : 'уведомление + Telegram'})`);
            }
          }
        } else if (data.startsWith('cover:')) {
          if (!worker) {
            await answerCallbackQuery(cq.id, 'Номер не привязан к FlowCat', true);
          } else {
            const coverId = data.slice('cover:'.length);
            const v2 = (await listCoverRequests(gw)).find((c) => c.id === coverId && isV2Cover(c));
            const r = v2 ? await takeCover(gw, v2, worker.phone, COMPANY_TZ) : await claimCover(gw, coverId, worker.phone);
            if (r.ok) {
              const inst = (await listInstances(gw, { from: '0000-01-01', to: '9999-12-31' })).find((i) => i.id === r.instanceId);
              await answerCallbackQuery(cq.id, 'Смена ваша! Спасибо.', true);
              const tell = () => tellManagers(gw, `👍 ${worker.name || worker.phone} берёт смену ${inst ? shiftLine(inst) : r.instanceId}`);
              await (v2 ? asV2(gw, tell) : tell());
            } else {
              await answerCallbackQuery(cq.id, r.reason === 'not_needed' ? 'Замена уже не нужна. Спасибо!' : r.reason === 'taken' ? 'Смену уже взял кто-то другой' : 'Предложение не найдено', true);
            }
          }
        } else if (!(await forwardToHermes(update))) {
          // Not a FlowCat button: Hermes's own (it answers the tap itself).
          await answerCallbackQuery(cq.id, '');
        }
      } catch (e) {
        console.error('telegram callback handling failed:', e);
        try { await answerCallbackQuery(cq.id, ''); } catch {}
      }
      return Response.json({ ok: true });
    }

    if (isForHermes(update, process.env.TELEGRAM_CALLS_CHAT_ID?.trim() ?? '')) await forwardToHermes(update);

    const msg = update?.message;
    const text: string = msg?.text ?? '';
    const chatId = String(msg?.chat?.id ?? '');
    const m = text.match(/^\/start\s+(\S+)/);
    if (m && chatId) {
      const phone = verifyLinkToken(m[1], getSigningKey());
      if (phone) {
        const gw = getGateway();
        const ok = await linkTelegramChat(gw, phone, chatId);
        const worker = ok ? await findWorker(gw, phone) : null;
        await sendTelegram(chatId, ok ? `✅ Connected${worker?.name ? ', ' + worker.name : ''}! You'll receive FlowCat alerts here.` : 'Could not connect — ask your manager.');
      } else {
        await sendTelegram(chatId, 'Invalid or expired link. Tap "Connect Telegram" in the app again.');
      }
    }
  } catch (err) {
    console.error('telegram webhook error:', err);
  }
  return Response.json({ ok: true }); // always 200 so Telegram doesn't retry
}
