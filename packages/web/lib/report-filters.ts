/** [worker phone, site] — the worker has attendance at the site in the chosen period. */
export type SiteWorkerPair = readonly [phone: string, site: string];

export interface NarrowInput {
  /** null while the pairs are not loaded: nothing is narrowed then. */
  pairs: readonly SiteWorkerPair[] | null;
  sites: readonly string[];
  workers: ReadonlyArray<{ phone: string; name: string }>;
  selectedSites: readonly string[];
  selectedPhones: readonly string[];
}

export interface Narrowed {
  sites: string[];
  workers: Array<{ phone: string; name: string }>;
  selectedSites: string[];
  selectedPhones: string[];
}

/**
 * Report filters that depend on each other: picking sites leaves only the workers who worked at them, and
 * picking workers leaves only the sites they worked at. Picks that no longer fit are dropped — they could not
 * match anything in the report anyway. With nothing picked on the other side, a list stays complete.
 */
export function narrowFilters(i: NarrowInput): Narrowed {
  const all = { sites: [...i.sites], workers: i.workers.map((w) => ({ ...w })) };
  if (!i.pairs) return { ...all, selectedSites: [...i.selectedSites], selectedPhones: [...i.selectedPhones] };

  const sitesOf = (phones: readonly string[]) => new Set(i.pairs!.filter(([p]) => phones.includes(p)).map(([, s]) => s));
  const phonesOf = (sites: readonly string[]) => new Set(i.pairs!.filter(([, s]) => sites.includes(s)).map(([p]) => p));

  const okSites = i.selectedPhones.length ? sitesOf(i.selectedPhones) : null;
  const okPhones = i.selectedSites.length ? phonesOf(i.selectedSites) : null;
  const selectedSites = i.selectedSites.filter((s) => !okSites || okSites.has(s));
  const selectedPhones = i.selectedPhones.filter((p) => !okPhones || okPhones.has(p));

  const availSites = selectedPhones.length ? sitesOf(selectedPhones) : null;
  const availPhones = selectedSites.length ? phonesOf(selectedSites) : null;
  return {
    sites: all.sites.filter((s) => !availSites || availSites.has(s)),
    workers: all.workers.filter((w) => !availPhones || availPhones.has(w.phone)),
    selectedSites,
    selectedPhones,
  };
}
