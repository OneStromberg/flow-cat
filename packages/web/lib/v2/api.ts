import 'server-only';
import type { Worker } from '@scourage/worklog-core';
import { requireManagerOrAdmin } from '../session';
import { v2Route } from './gate';

export type Body = Record<string, unknown>;
export const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');
export const strings = (v: unknown): string[] => (Array.isArray(v) ? v.map(str).filter(Boolean) : []);
export const isDate = (s: string): boolean => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`));
export const fail = (error: string, status = 400): Response => Response.json({ ok: false, error }, { status });

/** A /api/v2 handler for managers: testers only, JSON in, JSON out, one way to report trouble. `admin` = admins only. */
export function managerRoute(handler: (b: Body, me: Worker, req: Request) => Promise<Response | object>, opts: { admin?: boolean } = {}) {
  return v2Route(async (req) => {
    const me = await requireManagerOrAdmin();
    if (!me) return fail('Only managers can do this', 403);
    if (opts.admin && me.role !== 'admin') return fail('Only an admin can do this', 403);
    const b = req.method === 'GET' ? Object.fromEntries(new URL(req.url).searchParams) : (((await req.json().catch(() => null)) ?? {}) as Body);
    try {
      const r = await handler(b, me, req);
      return r instanceof Response ? r : Response.json({ ok: true, ...r });
    } catch (err) {
      console.error(`${new URL(req.url).pathname} failed:`, err);
      return fail('Not saved. Try again.', 503);
    }
  });
}
