/** An approved message from FlowCat's outbox (a manager tapped ✅). */
export interface OutItem { id: string; phone: string; text: string; name?: string }
/** Held this long while WhatsApp is down, then reported not sent (FlowCat calls it unknown at 10 min). */
const HOLD_MS = 8 * 60_000;

/**
 * Sends FlowCat's approved messages one at a time with a human-like pause, never the same id twice
 * (in this process), and keeps each result until FlowCat has acknowledged it on a heartbeat.
 */
export class Outbox {
  private queue: Array<OutItem & { at: number }> = [];
  private done = new Set<string>();
  private pending: Record<string, string> = {};
  private busy = false;
  private lastSentAt: number | null = null;

  take(items: OutItem[], nowMs = Date.now()): void {
    for (const it of items) {
      if (this.done.has(it.id) || this.queue.some((q) => q.id === it.id)) continue;
      this.queue.push({ ...it, at: nowMs });
    }
  }

  /** Roma turned sending off: nothing queued goes out; each is reported 'off'. */
  cancel(): void {
    for (const it of this.queue) { this.done.add(it.id); this.pending[it.id] = 'off'; }
    this.queue = [];
  }

  /**
   * exists → the chat jid for this phone, or null when the number isn't on WhatsApp. allowed() is asked before each
   * send (switch still on). The 10–20 s pause is kept from the last send, even one from an earlier drain.
   * Error 'not_connected' (thrown before anything is sent) keeps the item for the next drain, up to HOLD_MS.
   * A send that throws may still have reached WhatsApp, so it is reported 'unknown', not failed.
   */
  async drain(
    send: (jid: string, text: string, item: OutItem) => Promise<void>,
    exists: (phone: string) => Promise<string | null>,
    sleep: (ms: number) => Promise<void>,
    rand: () => number = Math.random,
    allowed: () => boolean = () => true,
    now: () => number = Date.now,
  ): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    try {
      while (this.queue.length) {
        if (!allowed()) { this.cancel(); break; }
        const it = this.queue.shift()!;
        this.done.add(it.id);
        if (now() - it.at > HOLD_MS) { this.pending[it.id] = 'not_connected'; continue; }
        let sending = false;
        try {
          const jid = await exists(it.phone);
          if (!jid) { this.pending[it.id] = 'not_on_whatsapp'; continue; }
          if (this.lastSentAt !== null) {
            const wait = 10_000 + Math.round(rand() * 10_000) - (now() - this.lastSentAt);
            if (wait > 0) await sleep(wait);
          }
          if (!allowed()) { this.pending[it.id] = 'off'; this.cancel(); break; }
          this.lastSentAt = now();
          sending = true;
          await send(jid, it.text, it);
          this.pending[it.id] = 'ok';
        } catch (e) {
          const msg = (e as Error).message || 'send_failed';
          if (msg === 'not_connected') { this.done.delete(it.id); this.queue.unshift(it); break; }
          this.pending[it.id] = sending ? 'unknown' : msg.slice(0, 200);
        }
      }
    } finally {
      this.busy = false;
    }
  }

  get size(): number { return this.queue.length; }

  /** Results not yet acknowledged by FlowCat. */
  results(): Record<string, string> {
    return { ...this.pending };
  }

  ack(ids: string[]): void {
    for (const id of ids) delete this.pending[id];
  }
}

/** "Is this number on WhatsApp?" lookups, one per 3 minutes (≤ 20/hour), each number at most once a day. */
export class CheckQueue {
  private queue: string[] = [];
  private lastAt = 0;
  private checked = new Map<string, number>();

  add(phones: string[], nowMs = Date.now()): void {
    for (const p of phones) {
      const at = this.checked.get(p);
      if (at !== undefined && nowMs - at < 86400_000) continue;
      if (!this.queue.includes(p)) this.queue.push(p);
    }
  }

  next(nowMs: number): string | null {
    if (!this.queue.length || nowMs - this.lastAt < 180_000) return null;
    const p = this.queue.shift()!;
    this.lastAt = nowMs;
    this.checked.set(p, nowMs);
    return p;
  }
}
