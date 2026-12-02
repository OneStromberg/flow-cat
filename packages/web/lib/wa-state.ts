import type { SheetsGateway } from '@scourage/sheets-helper';
import { saveWaStatus, getWaStatus, setWaMatched, listWaListen, listWaGroups, waAlertDue, type WaGroupRef } from '@scourage/worklog-core';

/** The WhatsApp listener (Hermes VM) reports here every minute and gets back whom to listen to. */
/** groups: Roma's current groups (id + name) — sent only while connected; absent = keep the last list. */
export interface WaStateBody { state: 'qr' | 'connected' | 'disconnected'; qr?: string; matched?: Record<string, boolean>; groups?: WaGroupRef[] }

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
  return { state: o.state, qr: typeof o.qr === 'string' ? o.qr.slice(0, 1000) : '', matched, ...(groups ? { groups } : {}) };
}

export async function handleWaState(gw: SheetsGateway, body: WaStateBody): Promise<{
  listen: Array<{ phone: string; name: string; role: string; note: string }>; groups: Array<{ jid: string; name: string; note: string }>;
}> {
  await saveWaStatus(gw, { state: body.state, qr: body.state === 'qr' ? body.qr ?? '' : '', updatedAt: new Date().toISOString(), ...(body.groups ? { groups: body.groups } : {}) });
  if (body.matched && Object.keys(body.matched).length) await setWaMatched(gw, body.matched);
  return {
    listen: (await listWaListen(gw)).map(({ phone, name, role, note }) => ({ phone, name, role, note })),
    groups: (await listWaGroups(gw)).map(({ jid, name, note }) => ({ jid, name, note })),
  };
}

/** Runs on FlowCat's side (missed-checkins schedule), so a dead listener or VM still raises the alarm. */
export async function checkWaHeartbeat(gw: SheetsGateway, nowMs: number, post: (text: string) => Promise<void>): Promise<boolean> {
  if (!waAlertDue(await getWaStatus(gw), nowMs)) return false;
  await saveWaStatus(gw, { alertedAt: new Date(nowMs).toISOString() });
  await post(WA_ALERT_TEXT);
  return true;
}
