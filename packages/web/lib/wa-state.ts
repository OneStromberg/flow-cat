import type { SheetsGateway } from '@scourage/sheets-helper';
import { saveWaStatus, getWaStatus, setWaMatched, listWaListen, listWaGroups, waAlertDue, claimWa, settleWa, WaSettleError, type WaSettled, waChecksDue, getWaSend, listWorkers, toE164, type WaGroupRef } from '@scourage/worklog-core';
import { tellManagers, iso } from './tell-managers';

/** The WhatsApp listener (Hermes VM) reports here every minute and gets back whom to listen to. */
/** groups: Roma's current groups (id + name) — sent only while connected; absent = keep the last list. */
/** sent: results of outbox sends since the last report — id → 'ok' or the reason it failed. */
export interface WaStateBody { state: 'qr' | 'connected' | 'disconnected'; qr?: string; matched?: Record<string, boolean>; groups?: WaGroupRef[]; sent?: Record<string, string> }

export const WA_ALERT_TEXT = '⚠️ WhatsApp отключён — откройте FlowCat → WhatsApp и отсканируйте QR';

export function parseWaStateBody(b: unknown): WaStateBody | null {
  const o = (b ?? {}) as Record<string, unknown>;
  if (o.state !== 'qr' && o.state !== 'connected' && o.state !== 'disconnected') return null;
  const matched: Record<string, boolean> = {};
  if (o.matched && typeof o.matched === 'object') for (const [k, v] of Object.entries(o.matched)) if (typeof v === 'boolean') matched[k] = v;
  const groups = Array.isArray(o.groups)
    ? (o.groups as Array<Record<string, unknown>>).filter((g) => typeof g?.jid === 'string' && /^[\d-]+@g\.us$/.test(g.jid))
      .slice(0, 300).map((g) => ({ jid: g.jid as string, name: typeof g.name === 'string' ? g.name.slice(0, 100) : '' }))
    : undefined;
  const sent: Record<string, string> = {};
  if (o.sent && typeof o.sent === 'object') {
    for (const [k, v] of Object.entries(o.sent)) if (typeof v === 'string' && Object.keys(sent).length < 20) sent[k.slice(0, 40)] = v.slice(0, 200);
  }
  return { state: o.state, qr: typeof o.qr === 'string' ? o.qr.slice(0, 1000) : '', matched, ...(groups ? { groups } : {}), ...(Object.keys(sent).length ? { sent } : {}) };
}

const toGroup = (gw: SheetsGateway) => async (text: string) => {
  const admins = (await listWorkers(gw)).filter((w) => w.admin);
  await tellManagers(gw, admins, () => text);
};

export async function handleWaState(gw: SheetsGateway, body: WaStateBody, post: (text: string) => Promise<void> = toGroup(gw)): Promise<{
  listen: Array<{ phone: string; name: string; role: string; note: string }>; groups: Array<{ jid: string; name: string; note: string }>;
  outbox: Array<{ id: string; phone: string; text: string; name: string }>; check: string[]; send_on: boolean;
}> {
  await saveWaStatus(gw, { state: body.state, qr: body.state === 'qr' ? body.qr ?? '' : '', updatedAt: new Date().toISOString(), ...(body.groups ? { groups: body.groups } : {}) });
  if (body.matched && Object.keys(body.matched).length) await setWaMatched(gw, body.matched);
  if (body.sent) await reportSent(gw, await reporting(gw, post, () => settleWa(gw, body.sent!)), post);
  const live = body.state === 'connected';
  const claim = live ? await reporting(gw, post, () => claimWa(gw)) : { items: [], settled: [] };
  await reportSent(gw, claim.settled, post);
  return {
    listen: (await listWaListen(gw)).map(({ phone, name, role, note }) => ({ phone, name, role, note })),
    groups: (await listWaGroups(gw)).map(({ jid, name, note }) => ({ jid, name, note })),
    // name: the listener forwards this person's replies for 10 min after sending, labelled with it
    outbox: claim.items.length ? await withNames(gw, claim.items) : [],
    check: live ? await waChecksDue(gw, Date.now(), 20) : [],
    send_on: (await getWaSend(gw)).on,
  };
}

async function withNames<T extends { phone: string }>(gw: SheetsGateway, items: T[]): Promise<Array<T & { name: string }>> {
  const names = new Map((await listWorkers(gw)).map((w) => [w.phone, w.name]));
  return items.map((it) => ({ ...it, name: names.get(it.phone) ?? '' }));
}

/** If a write fails partway, rows already settled are still announced (a retry skips them), then the error goes on. */
async function reporting<T>(gw: SheetsGateway, post: (text: string) => Promise<void>, run: () => Promise<T>): Promise<T> {
  try { return await run(); } catch (e) {
    if (e instanceof WaSettleError) await reportSent(gw, e.settled, post);
    throw e;
  }
}

const WHY: Record<string, string> = {
  not_on_whatsapp: 'нет WhatsApp', not_connected: 'WhatsApp не подключён', expired: 'не отправлено вовремя — WhatsApp был недоступен или отправка выключена',
  off: 'отправка выключена',
};

async function reportSent(gw: SheetsGateway, done: WaSettled[], post: (text: string) => Promise<void>) {
  if (!done.length) return;
  const names = new Map((await listWorkers(gw)).map((w) => [w.phone, w.name]));
  const who = (p: string) => iso(names.get(p) || toE164(p));
  const ok = done.filter((d) => d.ok).map((d) => who(d.phone));
  const lines = ok.length ? [`✓ WhatsApp отправлен: ${ok.join(', ')}`] : [];
  for (const d of done.filter((x) => !x.ok)) {
    lines.push(d.error === 'unknown'
      ? `❓ Неизвестно, ушёл ли WhatsApp ${who(d.phone)} — уточните у работника: ${toE164(d.phone)}`
      : `✉️ WhatsApp не ушёл ${who(d.phone)} (${WHY[d.error] ?? `ошибка: ${d.error}`}) — позвоните ${toE164(d.phone)}`);
  }
  try { await post(lines.join('\n')); } catch (e) { console.error('wa send report failed:', (e as Error).message); }
}

/** Runs on FlowCat's side (missed-checkins schedule), so a dead listener or VM still raises the alarm. */
export async function checkWaHeartbeat(gw: SheetsGateway, nowMs: number, post: (text: string) => Promise<void>): Promise<boolean> {
  if (!waAlertDue(await getWaStatus(gw), nowMs)) return false;
  await saveWaStatus(gw, { alertedAt: new Date(nowMs).toISOString() });
  await post(WA_ALERT_TEXT);
  return true;
}
