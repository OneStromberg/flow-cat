import 'server-only';
import { notFound, redirect } from 'next/navigation';
import { listWorkers, type Worker } from '@scourage/worklog-core';
import { requireWorker } from '../session';
import { getGateway } from '../sheets';
import { withHeldMessages } from './held';
import { isTester, messagesToAll } from './testers';

export const isManager = (w: Worker): boolean => w.role === 'manager' || w.role === 'admin';

/** Every /v2 page starts here (a layout alone is not enough: Next can render a page without its layout). */
export async function requireV2Worker(): Promise<Worker> {
  const worker = await requireWorker();
  if (!worker || !worker.active) redirect('/login');
  if (!isTester(worker.phone)) notFound();
  if (worker.onboarding) redirect('/onboarding');
  return worker;
}

/**
 * Wraps a route handler for /api/v2: testers only, and whatever it sends reaches testers only
 * until V2_MESSAGES=all. Existing handlers are passed in as they are, so their rules stay in one place.
 */
export function v2Route(handler: (req: Request) => Promise<Response>) {
  return async (req: Request): Promise<Response> => {
    const worker = await requireWorker();
    if (!worker || !worker.active) return Response.json({ error: 'unauthorized' }, { status: 401 });
    if (!isTester(worker.phone)) return Response.json({ error: 'not found' }, { status: 404 });
    if (messagesToAll()) return handler(req);
    const testers = (await listWorkers(getGateway())).filter((w) => w.active && isTester(w.phone));
    return withHeldMessages(testers, () => handler(req));
  };
}
