import type { Person } from './filter.ts';

/** sender: only in group chats — who wrote (see senderOf). */
export interface Item { at: string; from: 'person' | 'roma'; text: string; sender?: string }
export interface Batch { person: Person; items: Item[] }

/** Collects per-person messages in memory between flushes (every 30 s). Nothing is written anywhere. */
export class Batcher {
  private buf = new Map<string, Batch>();

  add(person: Person, item: Item): void {
    const b = this.buf.get(person.phone) ?? { person, items: [] };
    b.items.push(item);
    this.buf.set(person.phone, b);
  }

  /** Put batches Hermes didn't accept back in front of anything newer; capped so a long outage can't grow without end. */
  requeue(batches: Batch[]): void {
    for (const b of batches) {
      const cur = this.buf.get(b.person.phone);
      this.buf.set(b.person.phone, { person: b.person, items: [...b.items, ...(cur?.items ?? [])].slice(-200) });
    }
  }

  /** Empties the buffer; drops people no longer listened to and chats where only Roma wrote. */
  flush(listen: Map<string, Person>): Batch[] {
    const out = [...this.buf.values()].filter((b) => listen.has(b.person.phone) && b.items.some((i) => i.from === 'person'))
      .map((b) => ({ person: listen.get(b.person.phone)!, items: b.items }));
    this.buf.clear();
    return out;
  }
}
