import type { SheetsGateway } from '@scourage/sheets-helper';
import { saveWaStatus, getWaStatus, setWaMatched, listWaListen, waAlertDue } from '@scourage/worklog-core';

/** The WhatsApp listener (Hermes VM) reports here every minute and gets back whom to listen to. */
export interface WaStateBody { state: 'qr' | 'connected' | 'disconnected'; qr?: string; matched?: Record<string, boolean> }

export const WA_ALERT_TEXT = '⚠️ WhatsApp отключён — откройте FlowCat → WhatsApp и отсканируйте QR';

export function parseWaStateBody(b: unknown): WaStateBody | null {
  const o = (b ?? {}) as Record<string, unknown>;
  if (o.state !== 'qr' && o.state !== 'connected' && o.state !== 'disconnected') return null;
  const matched: Record<string, boolean> = {};
  if (o.matched && typeof o.matched === 'object') for (const [k, v] of Object.entries(o.matched)) if (typeof v === 'boolean') matched[k] = v;
  return { state: o.state, qr: typeof o.qr === 'string' ? o.qr.slice(0, 1000) : '', matched };
}

export async function handleWaState(gw: SheetsGateway, body: WaStateBody): Promise<{ listen: Array<{ phone: string; name: string; role: string; note: string }> }> {
  await saveWaStatus(gw, { state: body.state, qr: body.state === 'qr' ? body.qr ?? '' : '', updatedAt: new Date().toISOString() });
  if (body.matched && Object.keys(body.matched).length) await setWaMatched(gw, body.matched);
  return { listen: (await listWaListen(gw)).map(({ phone, name, role, note }) => ({ phone, name, role, note })) };
}

/** Runs on FlowCat's side (missed-checkins schedule), so a dead listener or VM still raises the alarm. */
export async function checkWaHeartbeat(gw: SheetsGateway, nowMs: number, post: (text: string) => Promise<void>): Promise<boolean> {
  if (!waAlertDue(await getWaStatus(gw), nowMs)) return false;
  await saveWaStatus(gw, { alertedAt: new Date(nowMs).toISOString() });
  await post(WA_ALERT_TEXT);
  return true;
}
