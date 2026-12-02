import type { SheetsGateway } from '@scourage/sheets-helper';
import { getSmsTemplates, renderSms, smsGate, smsSentToday, smsSegments, logSms, toE164, normalizePhone, DEFAULT_SMS_TEMPLATES, SMS_DAILY_CAP, type SmsLang } from '@scourage/worklog-core';
import { sendSms } from './sms';
import { iso } from './tell-managers';

export interface InvitePerson { phone: string; name: string; lang?: string; link: string }

/** {name} when FlowCat has no name (e.g. an unknown caller). */
const NO_NAME: Record<SmsLang, string> = { ru: 'друг', he: 'חבר/ה', en: 'there' };

const REASON = {
  not_configured: 'SMS не настроены', cap: `лимит ${SMS_DAILY_CAP} SMS в день`, throttled: 'уже отправляли за последний час', error: 'ошибка Twilio', store: 'сбой базы',
} as const;

/**
 * Sends each invitation by SMS and returns the text for the managers' group: who got an SMS, and — for anyone
 * the SMS didn't reach — their link to forward by hand, as before. Nothing here may throw: an invitation is never lost.
 */
export async function deliverInvites(
  gw: SheetsGateway,
  people: InvitePerson[],
  deps: { send?: typeof sendSms; now?: () => number } = {},
): Promise<string> {
  const send = deps.send ?? sendSms;
  const now = deps.now ?? Date.now;
  const quiet = async (f: () => Promise<unknown>) => { try { await f(); } catch (e) { console.error('sms log failed:', (e as Error).message); } };
  const tpls = await getSmsTemplates(gw).catch(() => null);
  const unique = [...new Map(people.map((p) => [normalizePhone(p.phone), p])).values()];

  // Decide first (one pass over the log, an in-memory daily budget), then send all at once:
  // a webhook can't wait for 30 SMS one after another.
  let budget = await smsSentToday(gw, now()).then((t) => SMS_DAILY_CAP - t.count).catch(() => -1);
  const plan = [];
  for (const p of unique) {
    const gate = budget < 0 ? 'store' : await smsGate(gw, p.phone, now()).catch(() => 'store' as const);
    const go = gate === 'ok' && budget > 0;
    if (go) budget--;
    plan.push({ p, why: go ? '' : gate === 'ok' ? 'cap' : gate });
  }
  const results = await Promise.all(plan.map(async ({ p, why }) => {
    if (why) {
      if (why === 'cap' || why === 'throttled') await quiet(() => logSms(gw, { phone: p.phone, kind: 'invite', status: why === 'cap' ? 'capped' : 'throttled', segments: 0 }, now()));
      return { p, reason: REASON[why as keyof typeof REASON] as string };
    }
    const lang: SmsLang = p.lang === 'he' || p.lang === 'en' ? p.lang : 'ru';
    const body = renderSms(tpls?.[lang].text ?? DEFAULT_SMS_TEMPLATES[lang], { name: p.name.trim() || NO_NAME[lang], link: p.link });
    const r = await send(p.phone, body).catch((e: Error) => ({ ok: false as const, error: e.message }));
    if (r.ok) {
      await quiet(() => logSms(gw, { phone: p.phone, kind: 'invite', status: 'sent', segments: smsSegments(body) }, now()));
      return { p, reason: '' };
    }
    if (r.error === 'not_configured') return { p, reason: REASON.not_configured };
    console.error('invite sms failed:', r.error);
    await quiet(() => logSms(gw, { phone: p.phone, kind: 'invite', status: 'failed', segments: 0 }, now()));
    const detail = r.error.replace(/^http_\d+:\s*/, '').slice(0, 120);
    return { p, reason: detail ? `${REASON.error}: ${detail}` : REASON.error };
  }));

  const who = (p: InvitePerson) => `${iso(p.name || toE164(p.phone))} (${toE164(p.phone)})`;
  const sent = results.filter((x) => !x.reason).map((x) => who(x.p));
  const failed = new Map<string, string[]>();
  for (const x of results.filter((r) => r.reason)) failed.set(x.reason, [...(failed.get(x.reason) ?? []), `• ${who(x.p)}: ${x.p.link}`]);
  const parts: string[] = [];
  if (sent.length) parts.push(`📨 SMS-приглашение отправлено: ${sent.join(', ')}`);
  for (const [reason, lines] of failed) parts.push(`📨 Не ушло по SMS (${reason}) — перешлите ссылку:\n${lines.join('\n')}`);
  return parts.join('\n\n');
}
