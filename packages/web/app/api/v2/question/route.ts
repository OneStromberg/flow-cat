import { listWorkers, toE164 } from '@scourage/worklog-core';
import { getGateway } from '../../../../lib/sheets';
import { requireWorker } from '../../../../lib/session';
import { tellManagers, iso } from '../../../../lib/tell-managers';
import { isDate, str } from '../../../../lib/v2/api';
import { v2Route } from '../../../../lib/v2/gate';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** "Hours look wrong?": a guard asks the managers to check one day. */
export const POST = v2Route(async (req) => {
  const worker = (await requireWorker())!;
  const b = ((await req.json().catch(() => null)) ?? {}) as Record<string, unknown>;
  const date = str(b.date), place = str(b.location).slice(0, 80), time = str(b.time).slice(0, 20), text = str(b.text).slice(0, 300);
  if (!isDate(date) || !text) return Response.json({ error: 'bad request' }, { status: 400 });
  try {
    const gw = getGateway();
    if (!(await gw.tryClaim(`hoursq|${worker.phone}|${date}|${place}`, 10 * 60_000))) return Response.json({ ok: true, repeat: true });
    // Managers' messages are in Russian, like the other alerts to their group.
    await tellManagers(gw, (await listWorkers(gw)).filter((w) => w.admin),
      () => `❓ ${iso(worker.name || worker.phone)} (${toE164(worker.phone)}) просит проверить часы: ${iso(place || '—')}, ${date.slice(8)}.${date.slice(5, 7)}${time ? `, ${time}` : ''}\n«${iso(text)}»`, { url: '/admin/attendance' });
    return Response.json({ ok: true });
  } catch (err) {
    console.error('hours question failed:', err);
    return Response.json({ error: 'server error' }, { status: 503 });
  }
});
