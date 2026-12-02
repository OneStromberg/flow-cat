/**
 * Hermes (the ops agent on the VM) shares FlowCat's Telegram bot. Telegram delivers every update to FlowCat's
 * webhook; FlowCat keeps its own buttons and /start links, and hands Hermes the managers' group messages and any
 * button tap that isn't FlowCat's (Hermes's own clarify buttons). Hermes replies through the Bot API itself.
 */
type Update = { message?: { chat?: { id?: number | string } }; edited_message?: { chat?: { id?: number | string } }; callback_query?: unknown };

/** Group messages (the agent decides itself whether it was addressed); callbacks only when FlowCat didn't handle them. */
export function isForHermes(update: Update, groupId: string): boolean {
  const chat = String((update.message ?? update.edited_message)?.chat?.id ?? '');
  return !!groupId && chat === groupId;
}

/** Best-effort; never throws. Waits at most 4 s so Telegram isn't kept waiting. */
export async function forwardToHermes(update: unknown, doFetch: typeof fetch = fetch): Promise<boolean> {
  const url = process.env.HERMES_WEBHOOK_URL?.trim();
  const secret = process.env.HERMES_TG_SECRET?.trim();
  if (!url || !secret) { console.warn('forwardToHermes: HERMES_WEBHOOK_URL / HERMES_TG_SECRET not set'); return false; }
  try {
    const res = await doFetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Telegram-Bot-Api-Secret-Token': secret },
      body: JSON.stringify(update),
      signal: AbortSignal.timeout(4000),
    });
    if (!res.ok) console.error('forwardToHermes: agent answered', res.status);
    return res.ok;
  } catch (err) {
    console.error('forwardToHermes failed:', err);
    return false;
  }
}

/** Hermes registers FlowCat's URL with its own secret, so Telegram may send either one. */
export function isTelegramSecret(got: string | null): boolean {
  const ok = [process.env.TELEGRAM_WEBHOOK_SECRET, process.env.HERMES_TG_SECRET].map((s) => s?.trim() ?? '').filter((s) => s.length >= 16);
  return !!got && ok.includes(got);
}
