import { getGateway } from '../../../../lib/sheets';
import { requireAdmin } from '../../../../lib/session';
import { getSmsTemplates, setSmsTemplate, smsSentToday, SMS_DAILY_CAP, SMS_PRICE_USD } from '@scourage/worklog-core';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Admin → SMS: the invitation templates and today's count. */
export async function GET() {
  if (!(await requireAdmin())) return Response.json({ error: 'unauthorized' }, { status: 401 });
  const gw = getGateway();
  const [templates, today] = await Promise.all([getSmsTemplates(gw), smsSentToday(gw, Date.now())]);
  return Response.json({ templates, today, cap: SMS_DAILY_CAP, price: SMS_PRICE_USD });
}

export async function POST(req: Request) {
  const admin = await requireAdmin();
  if (!admin) return Response.json({ error: 'unauthorized' }, { status: 401 });
  const b = (await req.json().catch(() => ({}))) as { lang?: unknown; text?: unknown };
  const r = await setSmsTemplate(getGateway(), String(b.lang ?? ''), String(b.text ?? ''), admin.name || admin.phone);
  return r.ok ? Response.json(r) : Response.json(r, { status: 400 });
}
