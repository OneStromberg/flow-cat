import { normalizeForSearch, searchOptions, type SearchableOption } from './city-search';

export type PickOption = SearchableOption;

const COLLATOR = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });

/** Hebrew names first (most places are Hebrew), then Latin, then Cyrillic, then anything else. Same on every browser. */
function scriptRank(label: string): number {
  const first = label.trim().match(/\p{L}/u)?.[0] ?? '';
  if (/\p{Script=Hebrew}/u.test(first)) return 0;
  if (/\p{Script=Latin}/u.test(first)) return 1;
  if (/\p{Script=Cyrillic}/u.test(first)) return 2;
  return first ? 3 : 4;
}

/** Alphabetical order inside each script; numbers sort by value (Site 2 before Site 10). */
export function sortByLabel<T extends { label: string }>(options: readonly T[]): T[] {
  return [...options].sort((a, b) => scriptRank(a.label) - scriptRank(b.label) || COLLATOR.compare(a.label, b.label));
}

/** What the dropdown lists for the typed text: matches in any language, or everything when nothing is typed. */
export function filterPick<T extends PickOption>(options: readonly T[], query: string): T[] {
  return searchOptions(options, query);
}

/** For filtering table rows: every typed word has to start a word of one of the fields. Empty text matches every row. */
export function matchesSearch(fields: readonly string[], query: string): boolean {
  const q = normalizeForSearch(query);
  if (!q) return true;
  const words = normalizeForSearch(fields.join(' ')).split(' ');
  return q.split(' ').every((w) => words.some((h) => h.startsWith(w)));
}
