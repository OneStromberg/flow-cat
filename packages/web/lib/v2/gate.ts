import 'server-only';
import { notFound, redirect } from 'next/navigation';
import type { Worker } from '@scourage/worklog-core';
import { requireWorker } from '../session';
import { getGateway } from '../sheets';
import { asV2 } from './held';
import { isTester, messagesToAll } from './testers';

export const isManager = (w: Worker): boolean => w.role === 'manager' || w.role === 'admin';

/** Every /v2 page starts here (a layout alone is not enough: Next can render a page without its layout). */
export async function requireV2Worker(): Promise<Worker> {
  const worker = await requireWorker();
  if (!worker || !worker.active) redirect('/login?next=/v2');
  if (!isTester(worker.phone)) notFound();
  if (worker.onboarding) redirect('/onboarding');
  return worker;
}

/** What a manager's page needs to know about who is looking. Guards are sent to their own screen. */
export async function requireV2Manager(): Promise<{ name: string; phone: string; role: string; testMode: boolean }> {
  const worker = await requireV2Worker();
  if (!isManager(worker)) redirect('/v2/shift');
  return { name: worker.name, phone: worker.phone, role: worker.role === 'admin' ? 'Admin' : 'Manager', testMode: !messagesToAll() };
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
    return asV2(getGateway(), () => handler(req));
  };
}
