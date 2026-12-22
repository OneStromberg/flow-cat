import type { SheetsGateway } from './gateway.ts';

/**
 * Cross-request read cache with a short TTL. A tab read is reused for up to
 * `ttlMs` across requests; any write (header/append/update) invalidates that
 * tab before AND after it runs, so the app always reflects its own writes —
 * including when another request re-read the tab while the write was in flight. Safe for this
 * codebase because rows are append-only + soft-deleted (never reordered/removed),
 * so a slightly-stale read never yields a wrong row index — at worst it misses a
 * just-appended row for a few seconds.
 *
 * Wrap the single backend gateway with this so bursts of navigation don't blow
 * the Google Sheets per-minute read quota. `now` is injectable for tests.
 */
export function createTtlCachingGateway(
  inner: SheetsGateway,
  ttlMs = 10000,
  now: () => number = () => Date.now(),
): SheetsGateway {
  const cache = new Map<string, { at: number; rows: Promise<string[][]> }>();
  // Invalidate before the write and again once it settles: a read that ran
  // while the write was in flight cached the old rows and must not outlive it.
  async function write(tab: string, run: () => Promise<void>): Promise<void> {
    cache.delete(tab);
    try {
      await run();
    } finally {
      cache.delete(tab);
    }
  }
  return {
    readTab(tab) {
      const e = cache.get(tab);
      if (e && now() - e.at < ttlMs) return e.rows;
      const rows = inner.readTab(tab);
      cache.set(tab, { at: now(), rows });
      return rows;
    },
    writeHeaderRow: (tab, headers) => write(tab, () => inner.writeHeaderRow(tab, headers)),
    appendRow: (tab, row) => write(tab, () => inner.appendRow(tab, row)),
    updateRow: (tab, rowNumber, row) => write(tab, () => inner.updateRow(tab, rowNumber, row)),
    // Pure pass-through — claims are never cached.
    tryClaim(key, ttlMs, nowMs) {
      return inner.tryClaim(key, ttlMs, nowMs);
    },
    // Filtered reads are small; pass through uncached.
    ...(inner.queryRows ? { queryRows: inner.queryRows.bind(inner) } : {}),
  };
}
