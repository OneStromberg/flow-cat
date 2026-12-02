import type { Person } from './filter.ts';

export interface Item { at: string; from: 'person' | 'roma'; text: string }
export interface Batch { person: Person; items: Item[] }

/** Collects per-person messages in memory between flushes (every 30 s). Nothing is written anywhere. */
export class Batcher {
  private buf = new Map<string, Batch>();

  add(person: Person, item: Item): void {
    const b = this.buf.get(person.phone) ?? { person, items: [] };
    b.items.push(item);
    this.buf.set(person.phone, b);
  }

  /** Empties the buffer; drops people no longer listened to and chats where only Roma wrote. */
  flush(listen: Map<string, Person>): Batch[] {
    const out = [...this.buf.values()].filter((b) => listen.has(b.person.phone) && b.items.some((i) => i.from === 'person'))
      .map((b) => ({ person: listen.get(b.person.phone)!, items: b.items }));
    this.buf.clear();
    return out;
  }
}
