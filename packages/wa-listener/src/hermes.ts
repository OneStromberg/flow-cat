import { createHmac } from 'node:crypto';
import type { Batch } from './batch.ts';

/** Hermes webhook "generic V2" signature: hex HMAC-SHA256 of "<timestamp>.<raw body>". */
export function signHermes(body: string, secret: string, tsSec: number): Record<string, string> {
  return { 'X-Webhook-Timestamp': String(tsSec), 'X-Webhook-Signature-V2': createHmac('sha256', secret).update(`${tsSec}.${body}`).digest('hex') };
}

export async function postBatch(batches: Batch[], url: string, secret: string, doFetch: typeof fetch = fetch): Promise<boolean> {
  if (!batches.length) return true;
  const body = JSON.stringify({ event: 'whatsapp_batch', batches });
  try {
    const r = await doFetch(url, {
      method: 'POST', headers: { 'Content-Type': 'application/json', ...signHermes(body, secret, Math.floor(Date.now() / 1000)) },
      body, signal: AbortSignal.timeout(20_000),
    });
    if (!r.ok) console.error('hermes post: HTTP', r.status);
    return r.ok;
  } catch (e) {
    console.error('hermes post failed:', (e as Error).message);
    return false;
  }
}
