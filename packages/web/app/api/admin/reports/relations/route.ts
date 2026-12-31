import { requireAdmin } from '../../../../../lib/session';
import { getGateway } from '../../../../../lib/sheets';
import { listAssignments, listAttendance, listInstances, normalizePhone } from '@scourage/worklog-core';

export const runtime = 'nodejs';

/**
 * Which worker belongs to which site in a period: [phone, site] pairs, from check-ins and from planned shifts
 * (a report by plan also has the shifts nobody checked in to).
 * The Reports screen uses them to narrow the site and worker lists to each other.
 */
export async function GET(req: Request) {
  const admin = await requireAdmin();
  if (!admin) return Response.json({ error: 'unauthorized' }, { status: 401 });

  const url = new URL(req.url);
  const from = url.searchParams.get('from') ?? '';
  const to = url.searchParams.get('to') ?? '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) {
    return Response.json({ error: 'from and to are required (YYYY-MM-DD)' }, { status: 400 });
  }

  try {
    const gw = getGateway();
    const [att, instances, assignments] = await Promise.all([listAttendance(gw, { from, to }), listInstances(gw, { from, to }), listAssignments(gw)]);
    const siteById = new Map(instances.map((i) => [i.id, i.location]));
    const planned = new Set(instances.filter((i) => i.status !== 'cancelled').map((i) => i.id));
    const seen = new Set<string>();
    const pairs: Array<[string, string]> = [];
    for (const a of [...att, ...assignments.filter((x) => planned.has(x.instanceId))]) {
      const site = siteById.get(a.instanceId);
      if (!site) continue;
      const phone = /^\d+$/.test(a.employeePhone) ? normalizePhone(a.employeePhone) : a.employeePhone;
      const key = `${phone}|${site}`;
      if (seen.has(key)) continue;
      seen.add(key);
      pairs.push([phone, site]);
    }
    return Response.json({ ok: true, pairs });
  } catch (err) {
    console.error('report relations failed:', err);
    return Response.json({ error: 'failed to load' }, { status: 503 });
  }
}
