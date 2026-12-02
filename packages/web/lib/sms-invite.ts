import type { SheetsGateway } from '@scourage/sheets-helper';
import { getSmsTemplates, renderSms, smsGate, smsSegments, logSms, toE164, type SmsLang } from '@scourage/worklog-core';
import { sendSms } from './sms';
import { iso } from './tell-managers';

export interface InvitePerson { phone: string; name: string; lang?: string; link: string }

/** {name} when FlowCat has no name (e.g. an unknown caller). */
const NO_NAME: Record<SmsLang, string> = { ru: 'друг', he: 'חבר/ה', en: 'there' };

const REASON: Record<string, string> = {
  not_configured: 'SMS не настроены', cap: 'лимит 30 SMS в день', throttled: 'уже отправляли за последний час', error: 'ошибка Twilio',
};

/**
 * Sends each invitation by SMS and returns the text for the managers' group: who got an SMS, and — for anyone
 * the SMS didn't reach — their link to forward by hand, as before. An invitation is never lost.
 */
export async function deliverInvites(
  gw: SheetsGateway,
  people: InvitePerson[],
  deps: { send?: typeof sendSms; now?: () => number } = {},
): Promise<string> {
  const send = deps.send ?? sendSms;
  const now = deps.now ?? Date.now;
  const tpls = await getSmsTemplates(gw);
  const sent: string[] = [];
  const failed = new Map<string, string[]>(); // reason → lines
  for (const p of people) {
    const who = `${iso(p.name || toE164(p.phone))} (${toE164(p.phone)})`;
    const fail = async (reason: keyof typeof REASON, status: 'failed' | 'capped' | 'throttled' | null) => {
      if (status) await logSms(gw, { phone: p.phone, kind: 'invite', status, segments: 0 }, now());
      failed.set(REASON[reason], [...(failed.get(REASON[reason]) ?? []), `• ${who}: ${p.link}`]);
    };
    const gate = await smsGate(gw, p.phone, now());
    if (gate === 'cap') { await fail('cap', 'capped'); continue; }
    if (gate === 'throttled') { await fail('throttled', 'throttled'); continue; }
    const lang: SmsLang = p.lang === 'he' || p.lang === 'en' ? p.lang : 'ru';
    const body = renderSms(tpls[lang].text, { name: p.name.trim() || NO_NAME[lang], link: p.link });
    const r = await send(p.phone, body);
    if (r.ok) {
      await logSms(gw, { phone: p.phone, kind: 'invite', status: 'sent', segments: smsSegments(body) }, now());
      sent.push(who);
    } else if (r.error === 'not_configured') await fail('not_configured', null);
    else {
      console.error('invite sms failed:', r.error);
      await fail('error', 'failed');
    }
  }
  const parts: string[] = [];
  if (sent.length) parts.push(`📨 SMS-приглашение отправлено: ${sent.join(', ')}`);
  for (const [reason, lines] of failed) parts.push(`📨 Не ушло по SMS (${reason}) — перешлите ссылку:\n${lines.join('\n')}`);
  return parts.join('\n\n');
}
