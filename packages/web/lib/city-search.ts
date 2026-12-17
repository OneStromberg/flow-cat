export interface SearchableOption {
  value: string;
  label: string;
  /** Extra text to match (for example the English name). */
  search?: string;
}

/** Lower-case, no Hebrew vowel marks, ё = е, quotes and hyphens read as spaces, spaces collapsed. */
export function normalizeForSearch(s: string): string {
  return s
    .normalize('NFKD')
    .replace(/[̀-֑ͯ-ׇ]/g, '') // accents (ё → е) and Hebrew vowel marks
    .toLowerCase()
    .replace(/[-–—_'"`’״׳.,()]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Options that match what was typed, in any of the option's names (Hebrew, Russian, English). Every typed
 * word has to start a word of the option; options whose name starts with the typed text come first.
 * An empty query returns everything.
 */
export function searchOptions<T extends SearchableOption>(options: readonly T[], query: string): T[] {
  const q = normalizeForSearch(query);
  if (!q) return [...options];
  const words = q.split(' ');
  const scored: Array<{ o: T; rank: number }> = [];
  for (const o of options) {
    const hay = normalizeForSearch(`${o.label} ${o.value} ${o.search ?? ''}`);
    const hayWords = hay.split(' ');
    if (!words.every((w) => hayWords.some((h) => h.startsWith(w)))) continue;
    scored.push({ o, rank: hay.startsWith(q) || normalizeForSearch(o.label).startsWith(q) ? 0 : 1 });
  }
  return scored.sort((a, b) => a.rank - b.rank).map((x) => x.o);
}
