import { normalizePhone, type Person } from './filter.ts';

const WINDOW_MS = 10 * 60_000;

/** After we send someone a WhatsApp, their replies are forwarded for 10 minutes (only that chat, then it stops). */
export class ReplyWindow {
  private open_ = new Map<string, { name: string; until: number }>();

  open(phone: string, name: string, nowMs: number): void {
    this.open_.set(normalizePhone(phone), { name, until: nowMs + WINDOW_MS });
  }

  /** Pass an earlier nowMs for a grace period. The listen list plus people whose window is still open (a listen-list entry wins). */
  merged(listen: Map<string, Person>, nowMs: number): Map<string, Person> {
    const m = new Map(listen);
    for (const [phone, w] of this.open_) {
      if (nowMs > w.until) continue; // kept: at most ~20 a day, gone on restart
      if (!m.has(phone)) m.set(phone, { phone, name: w.name, role: 'worker', note: 'Ответ на WhatsApp, который мы ему отправили (слушаем 10 минут после отправки)' });
    }
    return m;
  }
}
