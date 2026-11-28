import { timingSafeEqual } from 'node:crypto';
import { getGateway } from '../../../../lib/sheets';
import { sendTelegram } from '../../../../lib/telegram';
import { notifyRecipients } from '../../../../lib/push';
import { callFromVapiReport, saveCall, listWorkers, matchWorkerPhone, formatCallCard } from '@scourage/worklog-core';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function sameSecret(a: string, b: string): boolean {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length > 0 && x.length === y.length && timingSafeEqual(x, y);
}

/**
 * Vapi AI call secretary → end-of-call-report. Saves the call (Calls tab/collection) and
 * notifies: TELEGRAM_CALLS_CHAT_ID (a group) when set, else every admin via push-or-Telegram.
 * Spam is saved but never notified.
 */
export async function POST(req: Request) {
  if (!sameSecret(req.headers.get('x-vapi-secret') ?? '', process.env.VAPI_WEBHOOK_SECRET ?? '')) {
    return Response.json({ error: 'unauthorized' }, { status: 401 });
  }
  const body = await req.json().catch(() => null);
  const m = body?.message;
  if (m?.type !== 'end-of-call-report') return Response.json({ ok: true, ignored: m?.type ?? null });

  const call = callFromVapiReport(m);
  if (!call.id) return Response.json({ error: 'missing call id' }, { status: 400 });

  const gw = getGateway();
  const workers = await listWorkers(gw);
  call.workerPhone = matchWorkerPhone(call, workers.map((w) => w.phone));
  // A failed save returns 500 so Vapi retries; saveCall dedupes the retry.
  if (!(await saveCall(gw, call))) return Response.json({ ok: true, duplicate: true });
  if (call.isSpam) return Response.json({ ok: true, id: call.id, notified: false });

  const worker = workers.find((w) => w.phone === call.workerPhone);
  const cardUrl = worker ? `${new URL(req.url).origin}/admin/workers/${encodeURIComponent(worker.phone)}` : '';
  const text = formatCallCard(call, worker?.name ?? '') + (cardUrl ? `\n🔗 ${cardUrl}` : '');
  try {
    const group = process.env.TELEGRAM_CALLS_CHAT_ID?.trim();
    if (group) await sendTelegram(group, text);
    else await notifyRecipients(gw, workers.filter((w) => w.admin), () => text, { title: 'Звонок', url: cardUrl || '/admin' });
  } catch (err) {
    console.error('vapi webhook notify failed:', err); // the call is saved; don't make Vapi retry
  }
  return Response.json({ ok: true, id: call.id, notified: true });
}
