import { getGateway } from '../../../../lib/sheets';
import { requireWorker } from '../../../../lib/session';
import { loadProfileData } from '../../../../lib/data/worker-profile';
import { updateWorkerProfile } from '@scourage/worklog-core';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  const worker = await requireWorker();
  if (!worker || !worker.active) return Response.json({ error: 'unauthorized' }, { status: 401 });
  return Response.json(await loadProfileData(getGateway(), worker));
}

export async function POST(req: Request) {
  const worker = await requireWorker();
  if (!worker || !worker.active) return Response.json({ error: 'unauthorized' }, { status: 401 });
  let b: Record<string, unknown>;
  try {
    b = (await req.json()) ?? {};
  } catch {
    return Response.json({ error: 'bad json' }, { status: 400 });
  }
  const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
  try {
    const r = await updateWorkerProfile(getGateway(), worker.phone, {
      city: str(b.city),
      transportation: str(b.transportation),
      hebrewLevel: str(b.hebrewLevel),
      schedule: str(b.schedule),
      contactPhone: str(b.contactPhone),
      workCities: Array.isArray(b.workCities) ? b.workCities.map(str).filter(Boolean).slice(0, 50) : [],
    });
    if (!r.ok) return Response.json({ errors: r.errors }, { status: 400 });
    return Response.json({ ok: true });
  } catch (err) {
    console.error('profile save failed:', err);
    return Response.json({ error: 'save failed' }, { status: 503 });
  }
}
