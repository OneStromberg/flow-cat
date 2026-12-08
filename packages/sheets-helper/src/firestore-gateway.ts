import { createHash } from 'node:crypto';
import { Firestore } from '@google-cloud/firestore';
import type { RowQuery, SheetsGateway } from './gateway.ts';
import { filterRows } from './rows.ts';

// ---------------------------------------------------------------------------
// Loose structural types for the injectable client (test fake / real Firestore)
// ---------------------------------------------------------------------------

interface Snapshot {
  exists: boolean;
  data(): Record<string, unknown> | undefined;
}

interface DocRef {
  path: string;
  collection(name: string): CollRef;
  set(data: Record<string, unknown>, opts?: { merge?: boolean }): Promise<void>;
  get(): Promise<Snapshot>;
}

interface QueryResult {
  docs: Array<{ data(): Record<string, unknown> }>;
}

interface Query {
  where(field: string, op: '>=' | '<=' | 'in', value: unknown): Query;
  get(): Promise<QueryResult>;
}

interface CollRef {
  where(field: string, op: '>=' | '<=' | 'in', value: unknown): Query;
  doc(id: string): DocRef;
  orderBy(field: string): { get(): Promise<QueryResult> };
}

interface TxContext {
  get(ref: DocRef): Promise<Snapshot>;
  set(ref: DocRef, data: Record<string, unknown>, opts?: { merge?: boolean }): void;
}

interface FirestoreLike {
  collection(name: string): CollRef;
  // Generic to match the real Firestore#runTransaction<T>, which resolves to
  // whatever the update function returns (needed so tryClaim can return its
  // boolean result out of the transaction).
  runTransaction<T>(fn: (tx: TxContext) => Promise<T>): Promise<T>;
}

// ---------------------------------------------------------------------------
// Options
// ---------------------------------------------------------------------------

export interface FirestoreGatewayOptions {
  projectId: string;
  credentials: { client_email: string; private_key: string };
  /** Firestore root collection name (default: "sheets"). */
  rootCollection?: string;
  /** Named Firestore database id. Omit/undefined ⇒ the "(default)" database. */
  databaseId?: string;
  /**
   * Injectable Firestore-like client for testing. When omitted a real
   * `@google-cloud/firestore` Firestore instance is created.
   */
  firestore?: FirestoreLike;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const id = (n: number): string => String(n).padStart(9, '0');

/** Every row doc carries its cells as a map too (`_c.c3` = column 3, trimmed) so any column is queryable. */
export const cellIndex = (row: string[]): Record<string, string> =>
  Object.fromEntries(row.map((v, i) => [`c${i}`, (v ?? '').toString().trim()]));

const rowDoc = (n: number, row: string[]) => ({ _row: n, _cells: row, _c: cellIndex(row) });

/**
 * Sanitizes an arbitrary claim key into a valid Firestore doc id. Firestore
 * ids can't contain "/" (and have a handful of other restrictions), so we
 * replace disallowed characters and append a short content hash to avoid
 * collisions between two different keys that sanitize to the same string
 * (e.g. "a/b" and "a_b" would otherwise collide).
 */
function safeClaimDocId(key: string): string {
  const sanitized = key.replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 200);
  const hash = createHash('sha1').update(key).digest('hex').slice(0, 10);
  return `${sanitized || '_'}__${hash}`;
}

// ---------------------------------------------------------------------------
// Factory
// ---------------------------------------------------------------------------

export function createFirestoreGateway(opts: FirestoreGatewayOptions): SheetsGateway {
  const root = opts.rootCollection ?? 'sheets';

  const db: FirestoreLike =
    opts.firestore ??
    (new Firestore({
      projectId: opts.projectId,
      credentials: opts.credentials,
      // A named (non-default) database must be selected explicitly, else the
      // client connects to "(default)". `undefined` ⇒ the default database.
      ...(opts.databaseId ? { databaseId: opts.databaseId } : {}),
    }) as unknown as FirestoreLike);

  function tabRef(tab: string): DocRef {
    return db.collection(root).doc(tab);
  }

  function rowsRef(tab: string): CollRef {
    return db.collection(root).doc(tab).collection('rows');
  }

  function claimRef(key: string): DocRef {
    return db.collection(root).doc('_claims').collection('keys').doc(safeClaimDocId(key));
  }

  async function readTab(tab: string): Promise<string[][]> {
    const snap = await rowsRef(tab).orderBy('_row').get();
    return snap.docs.map((d) => (d.data()._cells ?? []) as string[]);
  }

  // Tabs whose old rows have been backfilled with `_c` (meta-doc flag, set by the backfill script).
  const indexedTabs = new Set<string>();

  return {
    readTab,

    async queryRows(tab: string, q: RowQuery): Promise<string[][]> {
      if (!indexedTabs.has(tab)) {
        if (!(await tabRef(tab).get()).data()?.indexed) return filterRows(await readTab(tab), q);
        indexedTabs.add(tab);
      }
      const header = ((await rowsRef(tab).doc(id(1)).get()).data()?._cells ?? []) as string[];
      if (header.length === 0) return [];
      const col = header.map((h) => (h ?? '').toString().trim()).indexOf(q.col);
      if (col < 0 || (q.in && q.in.length === 0)) return [header];
      const field = `_c.c${col}`;
      let parts: Query[];
      if (q.in) {
        parts = [];
        for (let i = 0; i < q.in.length; i += 30) parts.push(rowsRef(tab).where(field, 'in', q.in.slice(i, i + 30)));
      } else {
        let one: CollRef | Query = rowsRef(tab);
        if (q.from !== undefined) one = one.where(field, '>=', q.from);
        if (q.to !== undefined) one = one.where(field, '<=', q.to);
        parts = [one as Query];
      }
      const docs = (await Promise.all(parts.map((p) => p.get()))).flatMap((r) => r.docs.map((d) => d.data()));
      const rows = docs
        .filter((d) => (d._row as number) > 1)
        .sort((a, b) => (a._row as number) - (b._row as number))
        .map((d) => (d._cells ?? []) as string[]);
      return [header, ...rows];
    },

    async writeHeaderRow(tab: string, headers: string[]): Promise<void> {
      // Atomically write the header doc and update the tab meta-doc count.
      await db.runTransaction(async (tx) => {
        const t = await tx.get(tabRef(tab));
        const c = (t.data()?.count as number | undefined) ?? 0;
        tx.set(rowsRef(tab).doc(id(1)), rowDoc(1, headers));
        tx.set(tabRef(tab), { count: Math.max(c, 1) }, { merge: true });
      });
    },

    async appendRow(tab: string, row: string[]): Promise<void> {
      await db.runTransaction(async (tx) => {
        const t = await tx.get(tabRef(tab));
        const c = (t.data()?.count as number | undefined) ?? 0;
        const n = c + 1;
        tx.set(rowsRef(tab).doc(id(n)), rowDoc(n, row));
        tx.set(tabRef(tab), { count: n }, { merge: true });
      });
    },

    async updateRow(tab: string, rowNumber: number, row: string[]): Promise<void> {
      await rowsRef(tab).doc(id(rowNumber)).set(rowDoc(rowNumber, row));
    },

    async tryClaim(key: string, ttlMs: number, nowMs?: number): Promise<boolean> {
      const now = nowMs ?? Date.now();
      // Check-and-set happens INSIDE a single transaction, so two concurrent
      // tryClaim calls for the same key are serialized by Firestore and
      // exactly one observes "no prior claim" / "expired claim" → true.
      return db.runTransaction(async (tx) => {
        const ref = claimRef(key);
        const snap = await tx.get(ref);
        const last = snap.exists ? (snap.data()?.claimedAtMs as number | undefined) : undefined;
        if (last === undefined || now - last >= ttlMs) {
          tx.set(ref, { claimedAtMs: now });
          return true;
        }
        return false;
      });
    },
  };
}
