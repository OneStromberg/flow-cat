import { getGateway, COMPANY_TZ } from '../../../../lib/sheets';
import { requireManagerOrAdmin } from '../../../../lib/session';
import { addPlace, updatePlace, renamePlace, cascadeDeletePlace, listPlaces, todayISO, validateRest, type AddPlaceInput } from '@scourage/worklog-core';

export const runtime = 'nodejs';

const str = (v: unknown) => (typeof v === 'string' ? v : '');

/** Place fields from a request body. Contact name/phone are only passed on when the caller sent them. */
function placeInput(b: Record<string, unknown>): AddPlaceInput {
  const input: AddPlaceInput = {
    name: str(b.name), lat: str(b.lat), lng: str(b.lng), placeId: str(b.placeId), address: str(b.address),
    client: str(b.client), geofenceRadiusM: str(b.geofenceRadiusM), contact: str(b.contact), baseRate: str(b.baseRate), requiredAttributes: str(b.requiredAttributes), notes: str(b.notes),
    graceMins: str(b.graceMins ?? b.grace_mins),
  };
  if ('contactName' in b || 'contactPhone' in b) {
    input.contactName = str(b.contactName);
    input.contactPhone = str(b.contactPhone);
  }
  if ('arriveEarlyMins' in b) input.arriveEarlyMins = str(b.arriveEarlyMins);
  if ('roundShiftTimes' in b) {
    input.roundShiftTimes = b.roundShiftTimes === true;
    input.roundMaxMins = str(b.roundMaxMins);
  }
  return input;
}

/**
 * The Shabbat / holiday setting of a request. Only an admin may set it (it changes what is paid); it is left
 * alone when the caller did not send it. A refused value comes back as the field errors.
 */
function restInput(b: Record<string, unknown>, isAdmin: boolean): { ok: true; rest?: AddPlaceInput['rest'] } | { ok: false; errors: Record<string, string> } {
  if (!isAdmin || !('rest' in b)) return { ok: true };
  const r = validateRest(b.rest);
  return r.ok ? { ok: true, rest: r.value } : { ok: false, errors: r.errors };
}

export async function POST(req: Request) {
  const admin = await requireManagerOrAdmin();
  if (!admin) return Response.json({ error: 'unauthorized' }, { status: 401 });
  const isAdmin = admin.role === 'admin';

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: 'bad json' }, { status: 400 });
  }
  const b = (body ?? {}) as Record<string, unknown>;
  const input = placeInput(b);
  if (!isAdmin) {
    input.baseRate = '';
    // Rounding changes the hours in reports, so like the rate it is an admin setting.
    delete input.roundShiftTimes;
    delete input.roundMaxMins;
  }
  const rest = restInput(b, isAdmin);
  if (!rest.ok) return Response.json({ errors: rest.errors }, { status: 400 });
  if (rest.rest) input.rest = rest.rest;
  if (isAdmin && 'countNight' in b) input.countNight = b.countNight === true;

  try {
    const r = await addPlace(getGateway(), input);
    if (!r.ok) return Response.json({ errors: r.errors }, { status: 400 });
    return Response.json({ ok: true });
  } catch (err) {
    console.error('add place failed:', err);
    return Response.json({ error: 'save failed' }, { status: 503 });
  }
}

export async function DELETE(req: Request) {
  const admin = await requireManagerOrAdmin();
  if (!admin) return Response.json({ error: 'unauthorized' }, { status: 401 });

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: 'bad json' }, { status: 400 });
  }
  const b = (body ?? {}) as Record<string, unknown>;
  const name = typeof b.name === 'string' ? b.name : '';
  if (!name) return Response.json({ error: 'name required' }, { status: 400 });

  try {
    const r = await cascadeDeletePlace(getGateway(), name, todayISO(COMPANY_TZ));
    if (!r.ok) return Response.json({ error: r.error }, { status: 404 });
    return Response.json({ ok: true, templatesDeleted: r.templatesDeleted, instancesCancelled: r.instancesCancelled });
  } catch (err) {
    console.error('delete place failed:', err);
    return Response.json({ error: 'save failed' }, { status: 503 });
  }
}

export async function PUT(req: Request) {
  const admin = await requireManagerOrAdmin();
  if (!admin) return Response.json({ error: 'unauthorized' }, { status: 401 });
  const isAdmin = admin.role === 'admin';

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: 'bad json' }, { status: 400 });
  }
  const b = (body ?? {}) as Record<string, unknown>;
  const existingName = str(b.existingName);
  if (!existingName) return Response.json({ error: 'existingName required' }, { status: 400 });

  const input = placeInput(b);
  if (!isAdmin) {
    const existing = (await listPlaces(getGateway())).find((p) => p.name === existingName);
    input.baseRate = existing?.baseRate ?? '';
    delete input.roundShiftTimes;
    delete input.roundMaxMins;
  }
  const rest = restInput(b, isAdmin);
  if (!rest.ok) return Response.json({ error: Object.values(rest.errors)[0], errors: rest.errors }, { status: 400 });
  if (rest.rest) input.rest = rest.rest;
  if (isAdmin && 'countNight' in b) input.countNight = b.countNight === true;

  try {
    // Check the new name first, save the fields (which validates them), and only then rename everywhere
    // (shifts, schedules, work logs, workers' place lists) — so a refused name or a bad field changes nothing.
    const newName = input.name.trim();
    const renaming = newName !== '' && newName !== existingName;
    if (renaming) {
      if (newName.includes(',')) return Response.json({ error: 'name cannot contain a comma' }, { status: 409 });
      const all = await listPlaces(getGateway());
      if (!all.some((p) => p.name === existingName)) return Response.json({ error: 'Not found' }, { status: 404 });
      if (all.some((p) => p.name !== existingName && p.name.toLowerCase() === newName.toLowerCase())) {
        return Response.json({ error: 'A place with this name already exists' }, { status: 409 });
      }
    }
    const r = await updatePlace(getGateway(), existingName, input);
    if (!r.ok) return Response.json({ error: r.error }, { status: r.error === 'Not found' ? 404 : 400 });
    if (!renaming) return Response.json({ ok: true, name: existingName });
    const rn = await renamePlace(getGateway(), existingName, newName);
    if (!rn.ok) return Response.json({ error: rn.error }, { status: 409 });
    return Response.json({ ok: true, name: newName, renamed: rn.counts });
  } catch (err) {
    console.error('update place failed:', err);
    return Response.json({ error: 'save failed' }, { status: 503 });
  }
}
