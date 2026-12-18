import { requireAdmin } from '../../../../../lib/session';
import { getGateway, COMPANY_TZ } from '../../../../../lib/sheets';
import { listAttendance, listWorkers, listInstances, listPlaces, premiumCheck } from '@scourage/worklog-core';

export const runtime = 'nodejs';

/**
 * Places that count no Shabbat/holiday hours although people worked inside Fri 16:00 – Sun 04:00 in the period:
 * the Reports page shows them as a warning so a forgotten place is noticed. Informational only; it never changes pay.
 */
export async function GET(req: Request) {
  const admin = await requireAdmin();
  if (!admin) return Response.json({ error: 'unauthorized' }, { status: 401 });

  const url = new URL(req.url);
  const from = url.searchParams.get('from') ?? '';
  const to = url.searchParams.get('to') ?? '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to) || from > to) {
    return Response.json({ error: 'from and to must be dates, from not after to' }, { status: 400 });
  }

  try {
    const gw = getGateway();
    const [attendance, workers, instances, places] = await Promise.all([
      listAttendance(gw, { from, to }),
      listWorkers(gw),
      listInstances(gw, { from, to }),
      listPlaces(gw),
    ]);
    const rows = premiumCheck({
      attendance, instancesById: new Map(instances.map((i) => [i.id, i])), places, workers, range: { from, to }, tz: COMPANY_TZ,
    });
    return Response.json({ ok: true, places: rows });
  } catch (err) {
    console.error('premium check failed:', err);
    return Response.json({ error: 'failed to check' }, { status: 503 });
  }
}
