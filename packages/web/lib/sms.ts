import { normalizePhone, toE164 } from '@scourage/worklog-core';

/** The one place FlowCat talks to the SMS provider (Twilio for now). Used only for app invitations. */
export async function sendSms(to: string, body: string, doFetch: typeof fetch = fetch): Promise<{ ok: true } | { ok: false; error: string }> {
  const sid = process.env.TWILIO_ACCOUNT_SID?.trim();
  const token = process.env.TWILIO_AUTH_TOKEN?.trim();
  const from = process.env.TWILIO_SMS_FROM?.trim();
  if (!sid || !token || !from) return { ok: false, error: 'not_configured' };
  try {
    const r = await doFetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Authorization: `Basic ${Buffer.from(`${sid}:${token}`).toString('base64')}` },
      body: new URLSearchParams({ To: toE164(normalizePhone(to)), From: from, Body: body }).toString(),
      signal: AbortSignal.timeout(10_000),
    });
    if (r.ok) return { ok: true };
    const j = (await r.json().catch(() => ({}))) as { message?: string };
    return { ok: false, error: `http_${r.status}: ${j.message ?? ''}`.trim() };
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
}
