import { objectToRow, rowsToObjects, type SheetsGateway } from '@scourage/sheets-helper';
import { deleteTemplate, listTemplates } from './shift-templates.ts';
import { cancelFutureInstancesForTemplate } from './shift-instances.ts';
import { parseBriefing, serializeBriefing, type SiteBriefing } from './site-briefing.ts';
import { parseRest, serializeRest, type PlaceRest } from './place-rest.ts';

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
  /** Readable "name, phone" (or the old free text when nothing is split yet) — for messages and older callers. */
  contact: string;
  /** The person to contact at the place, and how to reach them. */
  contactName: string;
  contactPhone: string;
  /** Minutes before the shift start the worker should be at the place ('' = no requirement). */
  arriveEarlyMins: string;
  /** Reports count a start/end within roundMaxMins of the schedule as on schedule (see effective-hours). */
  roundShiftTimes: boolean;
  roundMaxMins: string;
  /** Shabbat / holiday hours of this place: off until its box is ticked, then its own hours and coefficient. */
  rest: PlaceRest;
  /** Reports show the hours above seven of a night shift as overtime (see night-shift.ts). */
  countNight?: boolean;
  /** What a worker needs to know on site: text, photos, a video link. */
  briefing: SiteBriefing;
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
  /** Old single free-text contact. Used only when contactName and contactPhone are both left out. */
  contact: string;
  contactName?: string;
  contactPhone?: string;
  arriveEarlyMins?: string;
  roundShiftTimes?: boolean;
  roundMaxMins?: string;
  /** Already validated (see validateRest). undefined = leave the stored setting as it is (on update). */
  rest?: PlaceRest;
  /** undefined = leave the stored one as it is (on update). */
  countNight?: boolean;
  /** undefined = leave the stored briefing as it is (on update). */
  briefing?: SiteBriefing;
  baseRate: string;
  requiredAttributes: string;
  notes: string;
  graceMins: string;
}

const PLACES_COLUMNS = ['place_name', 'active', 'lat', 'lng', 'place_id', 'address', 'client', 'geofence_radius_m', 'contact', 'base_rate', 'required_attributes', 'notes', 'grace_mins', 'contact_name', 'contact_phone', 'arrive_early_mins', 'round_shift_times', 'round_max_mins', 'briefing_json', 'rest_json', 'count_night'];

// ── Contact (name + phone) ────────────────────────────────────────────────────

const PHONE_IN_TEXT = /\+?\d[\d\s\-().]{5,}\d/;

/** Splits the old free-text contact ("Dana, 050-123-4567") into a name and a phone number. */
export function parseLegacyContact(text: string): { name: string; phone: string } {
  const t = (text ?? '').trim();
  if (!t) return { name: '', phone: '' };
  const m = PHONE_IN_TEXT.exec(t);
  if (!m) return { name: t, phone: '' };
  const name = `${t.slice(0, m.index)} ${t.slice(m.index + m[0].length)}`
    .replace(/^[\s,;:–—-]+|[\s,;:–—-]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return { name, phone: m[0].trim() };
}

export function formatContact(name: string, phone: string): string {
  return [name.trim(), phone.trim()].filter(Boolean).join(', ');
}

function contactFromRow(o: Record<string, string>): { contact: string; contactName: string; contactPhone: string } {
  const contactName = (o.contact_name ?? '').trim();
  const contactPhone = (o.contact_phone ?? '').trim();
  if (contactName || contactPhone) return { contactName, contactPhone, contact: formatContact(contactName, contactPhone) };
  const legacy = (o.contact ?? '').trim();
  const parsed = parseLegacyContact(legacy);
  return { contactName: parsed.name, contactPhone: parsed.phone, contact: legacy };
}

function contactFromInput(input: AddPlaceInput): { name: string; phone: string } {
  if (input.contactName !== undefined || input.contactPhone !== undefined) {
    return { name: (input.contactName ?? '').trim(), phone: (input.contactPhone ?? '').trim() };
  }
  return parseLegacyContact(input.contact);
}

function validPhone(s: string): boolean {
  const t = s.trim();
  if (!t) return true;
  if (!/^\+?[\d\s\-().]+$/.test(t)) return false;
  const digits = t.replace(/\D/g, '').length;
  return digits >= 7 && digits <= 15;
}

function validRoundMins(s: string): boolean {
  const t = s.trim();
  return /^\d{1,3}$/.test(t) && Number(t) >= 1 && Number(t) <= 120;
}

function validArriveEarly(s: string): boolean {
  const t = s.trim();
  return t === '' || (/^\d{1,3}$/.test(t) && Number(t) <= 240);
}

/** Field errors shared by add and update. */
function contactAndArrivalErrors(input: AddPlaceInput): Record<string, string> {
  const errors: Record<string, string> = {};
  if (input.contactPhone !== undefined && !validPhone(input.contactPhone)) errors.contactPhone = 'Enter a valid phone number';
  if (input.arriveEarlyMins !== undefined && !validArriveEarly(input.arriveEarlyMins)) errors.arriveEarlyMins = 'Must be a whole number of minutes (0–240)';
  if (input.roundShiftTimes && !validRoundMins(input.roundMaxMins ?? '')) errors.roundMaxMins = 'Enter the maximum rounding in minutes (1–120)';
  return errors;
}

/** Reads the Places header, adding any column this version needs but the sheet lacks. */
async function ensurePlacesHeader(gateway: SheetsGateway, rows: string[][]): Promise<string[]> {
  const existing = rows[0] && rows[0].length ? rows[0].map((h) => h.trim()) : [];
  const header = [...existing];
  for (const col of PLACES_COLUMNS) if (!header.includes(col)) header.push(col);
  if (existing.length === 0 || header.length !== existing.length) {
    await gateway.writeHeaderRow('Places', header);
  }
  return header;
}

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
      ...contactFromRow(o),
      arriveEarlyMins: (o.arrive_early_mins ?? '').trim(),
      roundShiftTimes: (o.round_shift_times ?? '').trim().toLowerCase() === 'yes',
      roundMaxMins: (o.round_max_mins ?? '').trim(),
      rest: parseRest(o.rest_json),
      countNight: (o.count_night ?? '').trim().toLowerCase() === 'yes',
      briefing: parseBriefing(o.briefing_json),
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
  const fieldErrors = Object.values(contactAndArrivalErrors(input));
  if (fieldErrors.length) return { ok: false, error: fieldErrors[0] };

  const rows = await gateway.readTab('Places');
  if (rows.length === 0) return { ok: false, error: 'Not found' };
  const oldHeader = rows[0].map((h) => h.trim());
  const nameIdx = oldHeader.indexOf('place_name');
  const activeIdx = oldHeader.indexOf('active');

  const i = rows.findIndex((r, idx) => idx > 0 && (r[nameIdx] ?? '').trim() === name);
  if (i < 0) return { ok: false, error: 'Not found' };

  const existingActive = activeIdx >= 0 ? (rows[i][activeIdx] ?? 'yes') : 'yes';
  const header = await ensurePlacesHeader(gateway, rows);
  const contact = contactFromInput(input);

  // Start from the stored row so columns this form does not manage are kept as they are.
  const record: Record<string, string> = Object.fromEntries(header.map((h, k) => [h, rows[i][k] ?? '']));
  Object.assign(record, {
    place_name: name,
    active: active === undefined ? existingActive : active ? 'yes' : 'no',
    lat: input.lat.trim(),
    lng: input.lng.trim(),
    place_id: input.placeId.trim(),
    address: input.address.trim(),
    client: input.client.trim(),
    geofence_radius_m: input.geofenceRadiusM.trim(),
    contact: formatContact(contact.name, contact.phone),
    contact_name: contact.name,
    contact_phone: contact.phone,
    base_rate: input.baseRate.trim(),
    required_attributes: input.requiredAttributes.trim(),
    notes: input.notes.trim(),
    grace_mins: input.graceMins.trim(),
  });
  if (input.arriveEarlyMins !== undefined) record.arrive_early_mins = input.arriveEarlyMins.trim();
  if (input.briefing !== undefined) record.briefing_json = serializeBriefing(input.briefing);
  if (input.rest !== undefined) record.rest_json = serializeRest(input.rest);
  if (input.countNight !== undefined) record.count_night = input.countNight ? 'yes' : '';
  if (input.roundShiftTimes !== undefined) {
    record.round_shift_times = input.roundShiftTimes ? 'yes' : '';
    record.round_max_mins = input.roundShiftTimes ? (input.roundMaxMins ?? '').trim() : (input.roundMaxMins ?? record.round_max_mins ?? '').trim();
  }

  await gateway.updateRow('Places', i + 1, objectToRow(record, header));
  return { ok: true };
}

/**
 * Copies the saved Shabbat/holiday setting of one place to others: both boxes, the weekly window, both coefficients and,
 * when asked, the special days (otherwise each target keeps its own). Nothing else of the targets changes, and an
 * unknown name changes nothing at all.
 */
export async function copyPlaceRest(
  gateway: SheetsGateway,
  from: string,
  to: string[],
  opts: { includeDays: boolean },
): Promise<{ ok: true; updated: number } | { ok: false; error: string }> {
  const source = from.trim();
  const targets = [...new Set(to.map((n) => n.trim()).filter(Boolean))].filter((n) => n !== source);
  if (targets.length === 0) return { ok: false, error: 'Choose at least one other place' };
  const rows = await gateway.readTab('Places');
  if (rows.length === 0) return { ok: false, error: 'Not found' };
  const nameIdx = rows[0].map((h) => h.trim()).indexOf('place_name');
  const rowOf = (name: string) => rows.findIndex((r, idx) => idx > 0 && (r[nameIdx] ?? '').trim() === name);
  const srcRow = rowOf(source);
  if (srcRow < 0) return { ok: false, error: `Place not found: ${source}` };
  const unknown = targets.filter((n) => rowOf(n) < 0);
  if (unknown.length) return { ok: false, error: `Place not found: ${unknown.join(', ')}` };

  const header = await ensurePlacesHeader(gateway, rows);
  const restIdx = header.indexOf('rest_json');
  const setting = parseRest(rows[srcRow][restIdx]);
  for (const name of targets) {
    const i = rowOf(name);
    const row = [...rows[i]];
    while (row.length < header.length) row.push('');
    const own = parseRest(row[restIdx]);
    row[restIdx] = serializeRest({ ...setting, days: opts.includeDays ? setting.days : own.days });
    await gateway.updateRow('Places', i + 1, row);
  }
  return { ok: true, updated: targets.length };
}

/** Saves only the site briefing of a place (the admin briefing form). */
export async function setPlaceBriefing(
  gateway: SheetsGateway,
  name: string,
  briefing: SiteBriefing,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const rows = await gateway.readTab('Places');
  if (rows.length === 0) return { ok: false, error: 'Not found' };
  const nameIdx = rows[0].map((h) => h.trim()).indexOf('place_name');
  const i = rows.findIndex((r, idx) => idx > 0 && (r[nameIdx] ?? '').trim() === name);
  if (i < 0) return { ok: false, error: 'Not found' };
  const header = await ensurePlacesHeader(gateway, rows);
  const record: Record<string, string> = Object.fromEntries(header.map((h, k) => [h, rows[i][k] ?? '']));
  record.briefing_json = serializeBriefing(briefing);
  await gateway.updateRow('Places', i + 1, objectToRow(record, header));
  return { ok: true };
}

/** Saves only who guards contact at a place. */
export async function setPlaceContact(
  gateway: SheetsGateway, name: string, contact: { name: string; phone: string },
): Promise<{ ok: true } | { ok: false; error: string }> {
  const rows = await gateway.readTab('Places');
  if (rows.length === 0) return { ok: false, error: 'Not found' };
  const nameIdx = rows[0].map((h) => h.trim()).indexOf('place_name');
  const i = rows.findIndex((r, idx) => idx > 0 && (r[nameIdx] ?? '').trim() === name);
  if (i < 0) return { ok: false, error: 'Not found' };
  const header = await ensurePlacesHeader(gateway, rows);
  const record: Record<string, string> = Object.fromEntries(header.map((h, k) => [h, rows[i][k] ?? '']));
  record.contact_name = contact.name.trim();
  record.contact_phone = contact.phone.trim();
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
  else if (name.includes(',')) errors.name = 'Name cannot contain a comma';
  if (!numeric(input.lat)) errors.lat = 'Select a place from the list';
  if (!numeric(input.lng)) errors.lng = 'Select a place from the list';
  if (input.geofenceRadiusM.trim() && !numeric(input.geofenceRadiusM)) errors.geofenceRadiusM = 'Must be a number';
  if (input.baseRate.trim() && !numeric(input.baseRate)) errors.baseRate = 'Must be a number';
  Object.assign(errors, contactAndArrivalErrors(input));

  if (name) {
    const objs = rowsToObjects(await gateway.readTab('Places'));
    if (objs.some((o) => (o.place_name ?? '').trim().toLowerCase() === name.toLowerCase())) {
      errors.name = 'A place with this name already exists';
    }
  }

  if (Object.keys(errors).length) return { ok: false, errors };

  const contact = contactFromInput(input);
  const record: Record<string, string> = {
    place_name: name,
    active: 'yes',
    lat: input.lat.trim(),
    lng: input.lng.trim(),
    place_id: input.placeId.trim(),
    address: input.address.trim(),
    client: input.client.trim(),
    geofence_radius_m: input.geofenceRadiusM.trim(),
    contact: formatContact(contact.name, contact.phone),
    contact_name: contact.name,
    contact_phone: contact.phone,
    arrive_early_mins: (input.arriveEarlyMins ?? '').trim(),
    round_shift_times: input.roundShiftTimes ? 'yes' : '',
    round_max_mins: (input.roundMaxMins ?? '').trim(),
    briefing_json: input.briefing ? serializeBriefing(input.briefing) : '',
    rest_json: input.rest ? serializeRest(input.rest) : '',
    count_night: input.countNight ? 'yes' : '',
    base_rate: input.baseRate.trim(),
    required_attributes: input.requiredAttributes.trim(),
    notes: input.notes.trim(),
    grace_mins: input.graceMins.trim(),
  };

  const rows = await gateway.readTab('Places');
  const header = await ensurePlacesHeader(gateway, rows);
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
