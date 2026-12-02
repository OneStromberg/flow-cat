import { listenMap, type Person, type Group } from './filter.ts';

/** groups: Roma's current WhatsApp groups (id + name only) so admins can pick some. */
export interface StateBody { state: 'qr' | 'connected' | 'disconnected'; qr?: string; matched?: Record<string, boolean>; groups?: Group[] }

/** Report status to FlowCat and get the listen list back. On any failure keep the previous list. */
export async function syncState(doFetch: typeof fetch, url: string, secret: string, body: StateBody, prev: Map<string, Person>): Promise<Map<string, Person>> {
  try {
    const r = await doFetch(url, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${secret}` },
      body: JSON.stringify(body), signal: AbortSignal.timeout(15_000),
    });
    if (!r.ok) { console.error('flowcat sync: HTTP', r.status); return prev; }
    const j = (await r.json()) as { listen?: Person[]; groups?: Group[] };
    return Array.isArray(j.listen) ? listenMap(j.listen, Array.isArray(j.groups) ? j.groups : []) : prev;
  } catch (e) {
    console.error('flowcat sync failed:', (e as Error).message);
    return prev;
  }
}
