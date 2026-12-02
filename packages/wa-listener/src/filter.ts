/** Which incoming messages may leave the listener: only 1:1 chats with numbers FlowCat admins added, recent ones. */
/** note = Roma's text: what we expect from this person (FlowCat admin), sent to Hermes with every batch. */
export interface Person { phone: string; name: string; role: string; note?: string }

/** Same rules as FlowCat's normalizePhone (worklog-core/src/data/phone.ts). */
export function normalizePhone(s: string): string {
  let d = (s ?? '').replace(/\D+/g, '');
  if (d.startsWith('00')) d = d.slice(2);
  if (d.startsWith('0')) d = '972' + d.slice(1);
  if (d.startsWith('9720')) d = '972' + d.slice(4);
  if (/^[57]\d{8}$/.test(d)) d = '972' + d;
  return d;
}

export function listenMap(people: Person[]): Map<string, Person> {
  return new Map(people.map((p) => [normalizePhone(p.phone), { ...p, phone: normalizePhone(p.phone) }]));
}

/** Phone of a personal-chat jid ("972…[:device]@s.whatsapp.net"); null for groups, lids, status, etc. */
export function phoneOfJid(jid: string | undefined | null): string | null {
  const m = /^(\d+)(?::\d+)?@s\.whatsapp\.net$/.exec(jid ?? '');
  return m ? m[1] : null;
}

const MAX_AGE_SEC = 10 * 60;

export function keep(m: { jid: string; altJid?: string; tsSec: number }, listen: Map<string, Person>, nowSec: number): Person | null {
  if (!m.jid.endsWith('@s.whatsapp.net') && !m.jid.endsWith('@lid')) return null; // groups, status, newsletters, broadcasts
  if (nowSec - m.tsSec > MAX_AGE_SEC) return null; // backlog after a reconnect
  const phone = phoneOfJid(m.jid) ?? phoneOfJid(m.altJid);
  return phone ? listen.get(normalizePhone(phone)) ?? null : null;
}

/** "notify" = live; "append" = queued while we were offline (still subject to the 10-minute cut). History sync never. */
export function acceptUpsert(type: string): boolean {
  return type === 'notify' || type === 'append';
}
