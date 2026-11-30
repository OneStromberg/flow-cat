import { getGateway } from '../../../../lib/sheets';
import { requireWorker } from '../../../../lib/session';
import { tellManagers } from '../../../../lib/tell-managers';
import { t, tf, type Lang } from '../../../../lib/i18n/strings';
import { listAssignments, listInstances, listPlaces, listWorkers, distanceMeters, toE164 } from '@scourage/worklog-core';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Worker is blocked by the geofence and taps "Tell my manager": post to the managers' Telegram group with where they are. */
export async function POST(req: Request) {
  const worker = await requireWorker();
  if (!worker || !worker.active) return Response.json({ error: 'unauthorized' }, { status: 401 });
  let b: Record<string, unknown>;
  try { b = (await req.json()) ?? {}; } catch { return Response.json({ error: 'bad json' }, { status: 400 }); }
  const instanceId = String(b.instanceId ?? '').trim();
  const lat = Number(b.lat);
  const lng = Number(b.lng);
  const kind = b.kind === 'denied' || b.kind === 'nosignal' || b.kind === 'other' || b.kind === 'noshift' ? b.kind : 'zone';
  const problem = String(b.problem ?? '').slice(0, 300);
  if (!instanceId && kind !== 'noshift') return Response.json({ error: 'instanceId required' }, { status: 400 });

  try {
    const gw = getGateway();
    if (kind === 'noshift') {
      // "I'm at work but have no shift today" — once per worker per 10 min
      if (!(await gw.tryClaim(`zonehelp|noshift|${worker.phone}`, 10 * 60_000))) return Response.json({ ok: true, repeat: true });
      const hasPos = Number.isFinite(lat) && Number.isFinite(lng);
      const noneAhead = b.noneAhead === true;
      await tellManagers(gw, (await listWorkers(gw)).filter((w) => w.admin), (lang) => tf(noneAhead ? 'alert.noShiftAtAll' : 'alert.noShift', lang, {
        name: worker.name,
        map: hasPos ? `https://maps.google.com/?q=${lat},${lng}` : '?',
        phone: toE164(worker.phone),
      }), { url: '/admin/shifts' });
      return Response.json({ ok: true });
    }
    if (!(await listAssignments(gw, { instanceId })).some((a) => a.employeePhone === worker.phone)) {
      return Response.json({ error: 'not assigned to this shift' }, { status: 403 });
    }
    // One message per worker per shift every 10 minutes — repeated taps don't spam the manager.
    if (!(await gw.tryClaim(`zonehelp|${kind}|${instanceId}|${worker.phone}`, 10 * 60_000))) return Response.json({ ok: true, repeat: true });

    const instance = (await listInstances(gw, { from: '0000-01-01', to: '9999-12-31' })).find((i) => i.id === instanceId);
    const place = (await listPlaces(gw)).find((p) => p.name === instance?.location);
    const hasPos = Number.isFinite(lat) && Number.isFinite(lng);
    const meters = hasPos && place?.lat && place?.lng ? distanceMeters(lat, lng, Number(place.lat), Number(place.lng)) : NaN;
    const distance = Number.isFinite(meters) ? (meters >= 1000 ? `${(meters / 1000).toFixed(1)} км` : `${Math.round(meters)} м`) : '?';
    const build = (lang: Lang) => kind === 'other' ? tf('alert.checkinProblem', lang, {
      problem: problem || '?',
      name: worker.name,
      location: instance?.location ?? '?',
      phone: toE164(worker.phone),
    }) : kind !== 'zone' ? tf('alert.noLocation', lang, {
      why: t(kind === 'denied' ? 'alert.why.denied' : 'alert.why.nosignal', lang),
      name: worker.name,
      location: instance?.location ?? '?',
      phone: toE164(worker.phone),
    }) : tf('alert.outsideZone', lang, {
      name: worker.name,
      location: instance?.location ?? '?',
      distance,
      map: hasPos ? `https://maps.google.com/?q=${lat},${lng}` : '?',
      phone: toE164(worker.phone),
    });
    await tellManagers(gw, (await listWorkers(gw)).filter((w) => w.admin), build, { url: '/admin/attendance' });
    return Response.json({ ok: true });
  } catch (err) {
    console.error('zone help failed:', err);
    return Response.json({ error: 'server error' }, { status: 503 });
  }
}
