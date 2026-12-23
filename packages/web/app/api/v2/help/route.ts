import { addHelpRequest, distanceMeters, listInstances, listPlaces } from '@scourage/worklog-core';
import { POST as current } from '../../checkin/help/route';
import { getGateway } from '../../../../lib/sheets';
import { requireWorker } from '../../../../lib/session';
import { v2Route } from '../../../../lib/v2/gate';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** "Tell my manager" and "I'm late": the current app's handler sends the message; here it is also kept for the manager's Today. */
export const POST = v2Route(async (req) => {
  const b = ((await req.clone().json().catch(() => null)) ?? {}) as Record<string, unknown>;
  const res = await current(req);
  if (!res.ok) return res;
  const { repeat } = (await res.clone().json()) as { repeat?: boolean };
  const worker = await requireWorker();
  if (repeat || !worker) return res;
  try {
    const gw = getGateway(), instanceId = String(b.instanceId ?? ''), late = Number(b.lateMins);
    let meters = '';
    if (b.kind === 'zone' && Number.isFinite(Number(b.lat)) && Number.isFinite(Number(b.lng))) {
      const site = (await listInstances(gw, { from: '0000-01-01', to: '9999-12-31' })).find((i) => i.id === instanceId)?.location;
      const place = (await listPlaces(gw)).find((p) => p.name === site);
      if (place?.lat && place.lng) meters = String(Math.round(distanceMeters(Number(b.lat), Number(b.lng), Number(place.lat), Number(place.lng))));
    }
    await addHelpRequest(gw, { instanceId, phone: worker.phone, kind: late > 0 ? 'late' : String(b.kind ?? 'other'), problem: late > 0 ? String(late) : String(b.problem ?? ''), meters });
  } catch (err) {
    console.error('help request not kept:', err); // the message itself went out
  }
  return res;
});
