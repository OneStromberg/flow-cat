import { objectToRow, rowsToObjects, type SheetsGateway } from '@scourage/sheets-helper';
import { deleteTemplate, listTemplates } from './shift-templates.ts';
import { cancelFutureInstancesForTemplate } from './shift-instances.ts';

export async function loadActivePlaces(gateway: SheetsGateway): Promise<string[]> {
  const objs = rowsToObjects(await gateway.readTab('Places'));
  return objs
    .filter((o) => {
      const name = (o.place_name ?? '').trim();
      const active = (o.active ?? '').trim().toLowerCase();
      return name !== '' && active !== 'no';
    })
    .map((o) => (o.place_name ?? '').trim());
}

export interface Place {
  name: string;
  active: boolean;
  lat: string;
  lng: string;
  placeId: string;
  address: string;
  client: string;
  geofenceRadiusM: string;
  contact: string;
  baseRate: string;
  requiredAttributes: string[];
  notes: string;
  graceMins: string;
}

export interface AddPlaceInput {
  name: string;
  lat: string;
  lng: string;
  placeId: string;
  address: string;
  client: string;
  geofenceRadiusM: string;
  contact: string;
  baseRate: string;
  requiredAttributes: string;
  notes: string;
  graceMins: string;
}

const PLACES_COLUMNS = ['place_name', 'active', 'lat', 'lng', 'place_id', 'address', 'client', 'geofence_radius_m', 'contact', 'base_rate', 'required_attributes', 'notes', 'grace_mins'];

export function wazeUrl(lat: string, lng: string): string {
  return `https://waze.com/ul?ll=${lat},${lng}&navigate=yes`;
}

export function googleMapsUrl(lat: string, lng: string, placeId: string): string {
  const base = `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`;
  return placeId ? `${base}&query_place_id=${placeId}` : base;
}

export async function listPlaces(gateway: SheetsGateway): Promise<Place[]> {
  const objs = rowsToObjects(await gateway.readTab('Places'));
  return objs
    .filter((o) => (o.place_name ?? '').trim() !== '')
    .map((o) => ({
      name: (o.place_name ?? '').trim(),
      active: (o.active ?? '').trim().toLowerCase() !== 'no',
      lat: (o.lat ?? '').trim(),
      lng: (o.lng ?? '').trim(),
      placeId: (o.place_id ?? '').trim(),
      address: (o.address ?? '').trim(),
      client: (o.client ?? '').trim(),
      geofenceRadiusM: (o.geofence_radius_m ?? '').trim() || '100',
      contact: (o.contact ?? '').trim(),
      baseRate: (o.base_rate ?? '').trim(),
      requiredAttributes: (o.required_attributes ?? '').split(',').map((s) => s.trim()).filter(Boolean),
      notes: (o.notes ?? '').trim(),
      graceMins: (o.grace_mins ?? '').trim(),
    }));
}

export async function updatePlace(
  gateway: SheetsGateway,
  name: string,
  input: AddPlaceInput,
  /** undefined = keep the current on/off state */
  active?: boolean,
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!numeric(input.lat)) return { ok: false, error: 'lat must be a valid number — select a place from the list' };
  if (!numeric(input.lng)) return { ok: false, error: 'lng must be a valid number — select a place from the list' };
  if (input.geofenceRadiusM.trim() && !numeric(input.geofenceRadiusM)) return { ok: false, error: 'geofenceRadiusM must be a number' };
  if (input.baseRate.trim() && !numeric(input.baseRate)) return { ok: false, error: 'baseRate must be a number' };

  const rows = await gateway.readTab('Places');
  if (rows.length === 0) return { ok: false, error: 'Not found' };
  const header = rows[0].map((h) => h.trim());
  const nameIdx = header.indexOf('place_name');
  const activeIdx = header.indexOf('active');

  const i = rows.findIndex((r, idx) => idx > 0 && (r[nameIdx] ?? '').trim() === name);
  if (i < 0) return { ok: false, error: 'Not found' };

  const existingActive = activeIdx >= 0 ? (rows[i][activeIdx] ?? 'yes') : 'yes';

  const record: Record<string, string> = {
    place_name: name,
    active: active === undefined ? existingActive : active ? 'yes' : 'no',
    lat: input.lat.trim(),
    lng: input.lng.trim(),
    place_id: input.placeId.trim(),
    address: input.address.trim(),
    client: input.client.trim(),
    geofence_radius_m: input.geofenceRadiusM.trim(),
    contact: input.contact.trim(),
    base_rate: input.baseRate.trim(),
    required_attributes: input.requiredAttributes.trim(),
    notes: input.notes.trim(),
    grace_mins: input.graceMins.trim(),
  };

  await gateway.updateRow('Places', i + 1, objectToRow(record, header));
  return { ok: true };
}

export async function deletePlace(
  gateway: SheetsGateway,
  name: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const rows = await gateway.readTab('Places');
  if (rows.length === 0) return { ok: false, error: 'Not found' };
  const header = rows[0].map((h) => h.trim());
  const nameIdx = header.indexOf('place_name');
  const activeIdx = header.indexOf('active');

  const i = rows.findIndex((r, idx) => idx > 0 && (r[nameIdx] ?? '').trim() === name);
  if (i < 0) return { ok: false, error: 'Not found' };

  const row = [...rows[i]];
  if (activeIdx >= 0) row[activeIdx] = 'no';

  await gateway.updateRow('Places', i + 1, row);
  return { ok: true };
}

function numeric(s: string): boolean {
  return s.trim() !== '' && Number.isFinite(Number(s));
}

export function placeGraceMins(place: { graceMins?: string } | undefined, def = 10): number {
  const n = Number((place?.graceMins ?? '').trim());
  return Number.isFinite(n) && n > 0 ? n : def;
}

export async function cascadeDeletePlace(
  gateway: SheetsGateway, name: string, today: string,
): Promise<{ ok: true; templatesDeleted: number; instancesCancelled: number } | { ok: false; error: string }> {
  const del = await deletePlace(gateway, name);
  if (!del.ok) return del;
  const templates = (await listTemplates(gateway)).filter((t) => t.active && t.location === name);
  let templatesDeleted = 0;
  let instancesCancelled = 0;
  for (const t of templates) {
    await deleteTemplate(gateway, t.id);
    templatesDeleted++;
    const res = await cancelFutureInstancesForTemplate(gateway, t.id, today);
    instancesCancelled += res.cancelled;
  }
  return { ok: true, templatesDeleted, instancesCancelled };
}

export async function addPlace(
  gateway: SheetsGateway,
  input: AddPlaceInput,
): Promise<{ ok: true } | { ok: false; errors: Record<string, string> }> {
  const errors: Record<string, string> = {};
  const name = input.name.trim();
  if (!name) errors.name = 'Required';
  if (!numeric(input.lat)) errors.lat = 'Select a place from the list';
  if (!numeric(input.lng)) errors.lng = 'Select a place from the list';
  if (input.geofenceRadiusM.trim() && !numeric(input.geofenceRadiusM)) errors.geofenceRadiusM = 'Must be a number';
  if (input.baseRate.trim() && !numeric(input.baseRate)) errors.baseRate = 'Must be a number';

  if (name) {
    const objs = rowsToObjects(await gateway.readTab('Places'));
    if (objs.some((o) => (o.place_name ?? '').trim().toLowerCase() === name.toLowerCase())) {
      errors.name = 'A place with this name already exists';
    }
  }

  if (Object.keys(errors).length) return { ok: false, errors };

  const record: Record<string, string> = {
    place_name: name,
    active: 'yes',
    lat: input.lat.trim(),
    lng: input.lng.trim(),
    place_id: input.placeId.trim(),
    address: input.address.trim(),
    client: input.client.trim(),
    geofence_radius_m: input.geofenceRadiusM.trim(),
    contact: input.contact.trim(),
    base_rate: input.baseRate.trim(),
    required_attributes: input.requiredAttributes.trim(),
    notes: input.notes.trim(),
    grace_mins: input.graceMins.trim(),
  };

  const rows = await gateway.readTab('Places');
  const existing = rows[0] && rows[0].length ? rows[0].map((h) => h.trim()) : [];
  const header = [...existing];
  for (const col of PLACES_COLUMNS) if (!header.includes(col)) header.push(col);
  if (existing.length === 0 || header.length !== existing.length) {
    await gateway.writeHeaderRow('Places', header);
  }
  await gateway.appendRow('Places', objectToRow(record, header));
  return { ok: true };
}

/** Tabs whose column holds one place name (exact match is renamed). */
const PLACE_NAME_COLUMNS: Array<[tab: string, col: string, key: 'templates' | 'shifts' | 'worklogs']> = [
  ['ShiftTemplates', 'location', 'templates'], ['ShiftInstances', 'location', 'shifts'], ['WorkLogs', 'place', 'worklogs'],
];

/**
 * Renames a place everywhere its name is stored: Places, shift templates, shifts, old work logs and workers'
 * place lists (comma-separated). Returns how many rows changed in each.
 */
export async function renamePlace(
  gateway: SheetsGateway, from: string, to: string,
): Promise<{ ok: true; counts: { templates: number; shifts: number; worklogs: number; workers: number } } | { ok: false; error: string }> {
  const name = to.trim();
  if (!name) return { ok: false, error: 'new name is empty' };
  if (name.includes(',')) return { ok: false, error: 'name cannot contain a comma' };
  const places = await gateway.readTab('Places');
  const nameIdx = (places[0] ?? []).map((h) => h.trim()).indexOf('place_name');
  const i = places.findIndex((r, idx) => idx > 0 && (r[nameIdx] ?? '').trim() === from);
  if (i < 0) return { ok: false, error: 'Not found' };
  if (places.some((r, idx) => idx > 0 && idx !== i && (r[nameIdx] ?? '').trim().toLowerCase() === name.toLowerCase())) return { ok: false, error: 'A place with this name already exists' };

  const counts = { templates: 0, shifts: 0, worklogs: 0, workers: 0 };
  for (const [tab, col, key] of PLACE_NAME_COLUMNS) {
    const rows = await gateway.readTab(tab);
    const c = (rows[0] ?? []).map((h) => h.trim()).indexOf(col);
    if (c < 0) continue;
    for (let r = 1; r < rows.length; r++) {
      if ((rows[r][c] ?? '').trim() !== from) continue;
      const row = [...rows[r]];
      row[c] = name;
      await gateway.updateRow(tab, r + 1, row);
      counts[key]++;
    }
  }
  const workers = await gateway.readTab('Workers');
  const pc = (workers[0] ?? []).map((h) => h.trim()).indexOf('places');
  if (pc >= 0) {
    for (let r = 1; r < workers.length; r++) {
      const list = (workers[r][pc] ?? '').split(',').map((s) => s.trim()).filter(Boolean);
      if (!list.includes(from)) continue;
      const row = [...workers[r]];
      row[pc] = list.map((p) => (p === from ? name : p)).join(', ');
      await gateway.updateRow('Workers', r + 1, row);
      counts.workers++;
    }
  }
  // The place row last: if anything above fails, a retry still finds the place under its old name.
  const row = [...places[i]];
  row[nameIdx] = name;
  await gateway.updateRow('Places', i + 1, row);
  return { ok: true, counts };
}
