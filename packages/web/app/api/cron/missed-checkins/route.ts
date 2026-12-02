import { getGateway, COMPANY_TZ } from '../../../../lib/sheets';
import { findMissedCheckins, recordAlerts, listWorkers, listAttendance, toE164 } from '@scourage/worklog-core';
import { notifyRecipients, notifyPhone, sendPushToPhone } from '../../../../lib/push';
import { tf, resolveLang } from '../../../../lib/i18n/strings';
import { tellManagers, iso } from '../../../../lib/tell-managers';
import { formatHmInTz } from '../../../../lib/format-time';
import { checkWaHeartbeat } from '../../../../lib/wa-state';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET ?? '';
  const auth = req.headers.get('authorization') ?? '';
  if (!secret || auth !== `Bearer ${secret}`) return Response.json({ error: 'unauthorized' }, { status: 401 });

  const gw = getGateway();
  const now = new Date().toISOString();

  try {
    const missed = await findMissedCheckins(gw, now, 10, COMPANY_TZ);
    const nowMs = Date.parse(now);
    const HORIZON_MS = 2 * 60 * 60 * 1000; // stop re-alerting ~2h after the expected time
    const workers = await listWorkers(gw);
    const phoneToName = new Map(workers.map((w) => [w.phone, w.name]));
    const phoneToLang = new Map(workers.map((w) => [w.phone, w.lang]));
    const admins = workers.filter((w) => w.admin);

    // Managers' Telegram group hears about a late worker once at the grace time and once more
    // 30 min later if they still haven't checked in; a missed check-out once. No 5-minute nagging.
    const REMIND_AFTER_MS = 30 * 60_000;
    const adminDue: Array<(typeof missed)[number] & { again?: boolean }> = [];
    for (const m of missed) {
      // stale missed check-ins stop alerting (check-out has no horizon)
      if (m.type === 'in' && Number.isFinite(nowMs) && nowMs - Date.parse(m.expectedAt) > HORIZON_MS) continue;

      const key = `${m.instanceId}|${m.employeePhone}|${m.type}`;
      if (await gw.tryClaim(`${key}|admin`, Infinity, nowMs)) {
        adminDue.push(m);
      } else if (
        m.type === 'in' &&
        nowMs >= Date.parse(m.expectedAt) + (m.graceMins ?? 10) * 60_000 + REMIND_AFTER_MS &&
        (await gw.tryClaim(`${key}|admin2`, Infinity, nowMs))
      ) {
        adminDue.push({ ...m, again: true });
      }

      // worker: one friendly nudge per event
      if (await gw.tryClaim(`${key}|worker`, Infinity, nowMs)) {
        const worker = workers.find((w) => w.phone === m.employeePhone);
        const workerLang = resolveLang(worker?.lang ?? phoneToLang.get(m.employeePhone));
        const body = tf(m.type === 'in' ? 'alert.workerLate' : 'alert.workerNoCheckout', workerLang, {
          location: m.location,
          time: formatHmInTz(m.expectedAt, COMPANY_TZ),
        });
        if (worker) {
          await notifyPhone(gw, worker, body, { url: '/app/checkin', urgent: true });
        } else {
          await sendPushToPhone(gw, m.employeePhone, { title: 'FlowCat', body, url: '/app/checkin' });
        }
      }
    }

    if (adminDue.length > 0) {
      const byLocation = new Map<string, typeof adminDue>();
      for (const m of adminDue) {
        const arr = byLocation.get(m.location) ?? [];
        arr.push(m);
        byLocation.set(m.location, arr);
      }

      // Who has ever checked in through the app: tells "never set up the app" apart from "forgot today".
      const duePhones = new Set(adminDue.map((m) => m.employeePhone));
      const usedApp = new Set(
        (await listAttendance(gw, {})).filter((a) => duePhones.has(a.employeePhone) && a.checkInAt).map((a) => a.employeePhone),
      );

      // One message per run: places as sub-headers, so a 15:00 shift change is one Telegram post.
      await tellManagers(gw, admins, (lang) => {
        const blocks = [...byLocation].map(([location, events]) => [
          `📍 ${iso(location)}`,
          ...events.map((m) => tf(
            m.type === 'out' ? 'alert.noCheckoutLine' : m.again ? 'alert.lateAgainLine' : 'alert.lateLine',
            lang,
            {
              name: iso(phoneToName.get(m.employeePhone) || m.employeePhone),
              time: formatHmInTz(m.expectedAt, COMPANY_TZ),
              phone: toE164(m.employeePhone),
            },
          ) + (usedApp.has(m.employeePhone) ? '' : `\n   ${tf('alert.neverUsedApp', lang, {})}`)),
        ].join('\n'));
        return `${tf('alert.missedGroupHeader', lang, {})} (${adminDue.length})\n\n${blocks.join('\n\n')}`;
      }, { url: '/admin/attendance', replyMarkup: remindButtons(adminDue, phoneToName) });

      await recordAlerts(gw, adminDue); // audit trail
    }

    // Same schedule doubles as the WhatsApp listener's heartbeat check (a dead VM can't alarm for itself).
    try { await checkWaHeartbeat(gw, nowMs, (t) => tellManagers(gw, admins, () => t)); } catch (e) { console.error('wa heartbeat check failed:', e); }

    return Response.json({ ok: true, missed: missed.length, alerted: adminDue.length });
  } catch (err) {
    console.error('missed-checkins cron failed:', err);
    try {
      const workers = await listWorkers(gw);
      const admins = workers.filter((w) => w.admin);
      await notifyRecipients(gw, admins, (lang) => tf('alert.missedDetectorFailed', lang, {}));
    } catch (notifyErr) {
      console.error('missed-checkins failure-notify failed:', notifyErr);
    }
    return Response.json({ error: 'detection failed' }, { status: 500 });
  }
}

/** "🔔 Name" per late worker (2 per row): a manager's tap pushes a check-in reminder (telegram webhook, remind:). */
function remindButtons(events: Array<{ type: string; employeePhone: string }>, names: Map<string, string>) {
  const phones = [...new Set(events.filter((m) => m.type === 'in').map((m) => m.employeePhone))];
  if (!phones.length) return undefined;
  const buttons = phones.map((p) => ({ text: `🔔 ${(names.get(p) || p).split(' ')[0]}`, callback_data: `remind:${p}` }));
  const rows = [];
  for (let i = 0; i < buttons.length; i += 2) rows.push(buttons.slice(i, i + 2));
  return { inline_keyboard: rows };
}
