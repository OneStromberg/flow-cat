import { getGateway } from '../../../../lib/sheets';
import { requireManagerOrAdmin } from '../../../../lib/session';
import { fullName, nameErrors } from '../../../../lib/full-name';
import { addWorker, type AddWorkerInput } from '@scourage/worklog-core';

export const runtime = 'nodejs';

export async function POST(req: Request) {
  const admin = await requireManagerOrAdmin();
  if (!admin) return Response.json({ error: 'unauthorized' }, { status: 401 });

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: 'bad json' }, { status: 400 });
  }
  const b = (body ?? {}) as Record<string, unknown>;
  const str = (v: unknown) => (typeof v === 'string' ? v : '');
  // Only an admin caller may set a worker's role. A manager caller (also
  // gated in here since this route now allows requireManagerOrAdmin) can
  // never grant admin/manager to anyone, including themselves — every
  // worker they add is forced to 'worker' regardless of the request body.
  const requestedRole = typeof b.role === 'string' ? b.role : 'worker';
  const role = admin.role === 'admin' ? requestedRole : 'worker';
  // The admin form sends the name as two fields; a caller that still sends one "name" keeps working.
  let name = str(b.name);
  if ('firstName' in b || 'lastName' in b) {
    const errors = nameErrors(b.firstName, b.lastName);
    if (Object.keys(errors).length) return Response.json({ errors }, { status: 400 });
    name = fullName(b.firstName, b.lastName) ?? '';
  }
  const input: AddWorkerInput = {
    phone: str(b.phone), teudatZeut: str(b.teudatZeut), name,
    places: Array.isArray(b.places) ? (b.places as unknown[]).map(str).filter(Boolean) : [],
    city: str(b.city), age: str(b.age), birthdate: str(b.birthdate),
    transportation: str(b.transportation), hebrewLevel: str(b.hebrewLevel),
    payType: str(b.payType), payAmount: str(b.payAmount), schedule: str(b.schedule), gender: str(b.gender),
    payStructure: str(b.payStructure), payRate: str(b.payRate),
    role,
  };

  try {
    const r = await addWorker(getGateway(), input);
    if (!r.ok) return Response.json({ errors: r.errors }, { status: 400 });
    return Response.json({ ok: true });
  } catch (err) {
    console.error('add worker failed:', err);
    return Response.json({ error: 'save failed' }, { status: 503 });
  }
}
