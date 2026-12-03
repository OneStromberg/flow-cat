import { listenMap, type Person, type Group } from './filter.ts';
import type { OutItem } from './sender.ts';

/** groups: Roma's current WhatsApp groups (id + name only) so admins can pick some. */
/** sent: outbox results not yet acknowledged (id → 'ok' or why it failed). */
export interface StateBody { state: 'qr' | 'connected' | 'disconnected'; qr?: string; matched?: Record<string, boolean>; groups?: Group[]; sent?: Record<string, string> }
/** ok=false: FlowCat didn't answer — keep the previous list, hand out nothing, keep results for next time. */
/** sendOn: Roma's switch as FlowCat sees it now. */
export interface SyncResult { ok: boolean; listen: Map<string, Person>; outbox: OutItem[]; check: string[]; sendOn: boolean }

/** Report status (and send results) to FlowCat; get the listen list, approved messages and numbers to look up. */
export async function syncState(doFetch: typeof fetch, url: string, secret: string, body: StateBody, prev: Map<string, Person>): Promise<SyncResult> {
  const fail = { ok: false, listen: prev, outbox: [], check: [], sendOn: true };
  try {
    const r = await doFetch(url, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${secret}` },
      body: JSON.stringify(body), signal: AbortSignal.timeout(15_000),
    });
    if (!r.ok) { console.error('flowcat sync: HTTP', r.status); return fail; }
    const j = (await r.json()) as { listen?: Person[]; groups?: Group[]; outbox?: OutItem[]; check?: string[]; send_on?: boolean };
    const outbox = Array.isArray(j.outbox) ? j.outbox.filter((o) => typeof o?.id === 'string' && typeof o.phone === 'string' && typeof o.text === 'string') : [];
    return {
      ok: true,
      listen: Array.isArray(j.listen) ? listenMap(j.listen, Array.isArray(j.groups) ? j.groups : []) : prev,
      outbox, check: Array.isArray(j.check) ? j.check.filter((p) => typeof p === 'string') : [], sendOn: j.send_on === true,
    };
  } catch (e) {
    console.error('flowcat sync failed:', (e as Error).message);
    return fail;
  }
}
