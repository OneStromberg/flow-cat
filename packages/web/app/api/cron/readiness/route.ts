import { getGateway, COMPANY_TZ } from '../../../../lib/sheets';
import { tellManagers } from '../../../../lib/tell-managers';
import { readinessButtons } from '../../../../lib/readiness-card';
import { addDaysISO } from '../../../../lib/data/worker-checkin';
import { loadReadiness, buildReadiness, listWorkers, todayISO } from '@scourage/worklog-core';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Evening "who is ready for tomorrow" card to the managers' group (Vercel cron; later the Hermes agent).
 * ?date=YYYY-MM-DD checks another day. Days without shifts post nothing.
 */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET ?? '';
  if (!secret || req.headers.get('authorization') !== `Bearer ${secret}`) return Response.json({ error: 'unauthorized' }, { status: 401 });
  const q = new URL(req.url).searchParams.get('date') ?? '';
  const date = /^\d{4}-\d{2}-\d{2}$/.test(q) ? q : addDaysISO(todayISO(COMPANY_TZ), 1);
  const gw = getGateway();
  const r = await loadReadiness(gw, date);
  if (!r.shifts.length) return Response.json({ ok: true, date, posted: false });
  await tellManagers(gw, (await listWorkers(gw)).filter((w) => w.admin), () => buildReadiness(r), { url: '/admin', replyMarkup: readinessButtons(r) });
  return Response.json({ ok: true, date, posted: true, counts: r.counts });
}
