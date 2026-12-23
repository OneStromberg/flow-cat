import { objectToRow, queryRows, rowsToObjects, type SheetsGateway } from '@scourage/sheets-helper';

export interface Attendance {
  id: string;
  instanceId: string;
  employeePhone: string;
  date: string;
  checkInAt: string;
  checkInLat: string;
  checkInLng: string;
  checkInPhoto: string;
  checkInInGeofence: boolean;
  checkOutAt: string;
  checkOutLat: string;
  checkOutLng: string;
  checkOutPhoto: string;
  checkOutInGeofence: boolean;
  hours: string;
  /** open, closed, corrected. A record with status `deleted` is kept in storage and never returned. */
  status: string;
  /** Phone of the manager who entered or last corrected the record; absent when nobody did. */
  editedBy?: string;
}

const ATT_COLUMNS = [
  'id', 'instance_id', 'employee_phone', 'date',
  'check_in_at', 'check_in_lat', 'check_in_lng', 'check_in_photo', 'check_in_in_geofence',
  'check_out_at', 'check_out_lat', 'check_out_lng', 'check_out_photo', 'check_out_in_geofence',
  'hours', 'status', 'edited_by', 'edited_at', 'deleted_by', 'deleted_at',
];

/** Deleted records stay in the table (who and when), but nothing may count them any more. */
const isDeleted = (o: Record<string, string>): boolean => (o.status ?? '').trim() === 'deleted';

// ── Header helper ─────────────────────────────────────────────────────────────

async function ensureAttHeader(gateway: SheetsGateway): Promise<string[]> {
  const rows = await gateway.readTab('Attendance');
  const existing = rows[0] && rows[0].length ? rows[0].map((h) => h.trim()) : [];
  const header = [...existing];
  for (const c of ATT_COLUMNS) if (!header.includes(c)) header.push(c);
  if (existing.length === 0 || header.length !== existing.length) {
    await gateway.writeHeaderRow('Attendance', header);
  }
  return header;
}

// ── Pure helpers ──────────────────────────────────────────────────────────────

export function distanceMeters(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
}

export function withinGeofence(distM: number, radiusM: number): boolean {
  return distM <= radiusM;
}

export function hoursBetween(a: string, b: string): number {
  const t1 = Date.parse(a);
  const t2 = Date.parse(b);
  if (!Number.isFinite(t1) || !Number.isFinite(t2)) return 0;
  return Math.round(((t2 - t1) / 3600000) * 100) / 100;
}

// ── Row → object mapper ───────────────────────────────────────────────────────

function toAttendance(o: Record<string, string>): Attendance {
  return {
    id: (o.id ?? '').trim(),
    instanceId: (o.instance_id ?? '').trim(),
    employeePhone: (o.employee_phone ?? '').trim(),
    date: (o.date ?? '').trim(),
    checkInAt: (o.check_in_at ?? '').trim(),
    checkInLat: (o.check_in_lat ?? '').trim(),
    checkInLng: (o.check_in_lng ?? '').trim(),
    checkInPhoto: (o.check_in_photo ?? '').trim(),
    checkInInGeofence: (o.check_in_in_geofence ?? '').trim() === 'yes',
    checkOutAt: (o.check_out_at ?? '').trim(),
    checkOutLat: (o.check_out_lat ?? '').trim(),
    checkOutLng: (o.check_out_lng ?? '').trim(),
    checkOutPhoto: (o.check_out_photo ?? '').trim(),
    checkOutInGeofence: (o.check_out_in_geofence ?? '').trim() === 'yes',
    hours: (o.hours ?? '').trim(),
    status: (o.status ?? '').trim(),
    ...((o.edited_by ?? '').trim() ? { editedBy: o.edited_by.trim() } : {}),
  };
}

// ── Public API ────────────────────────────────────────────────────────────────

export async function listAttendance(
  gateway: SheetsGateway,
  filter: { instanceId?: string; employeePhone?: string; from?: string; to?: string },
): Promise<Attendance[]> {
  // Narrowest indexed column first; the filters below still apply in full.
  const q = filter.instanceId ? { col: 'instance_id', in: [filter.instanceId] }
    : filter.from || filter.to ? { col: 'date', from: filter.from, to: filter.to }
    : filter.employeePhone ? { col: 'employee_phone', in: [filter.employeePhone] }
    : null;
  const objs = rowsToObjects(q ? await queryRows(gateway, 'Attendance', q) : await gateway.readTab('Attendance'));
  return objs
    .filter((o) => (o.id ?? '').trim() !== '' && !isDeleted(o))
    .filter((o) => !filter.instanceId || (o.instance_id ?? '').trim() === filter.instanceId)
    .filter((o) => !filter.employeePhone || (o.employee_phone ?? '').trim() === filter.employeePhone)
    .filter((o) => {
      if (!filter.from && !filter.to) return true;
      const date = (o.date ?? '').trim();
      if (filter.from && date < filter.from) return false;
      if (filter.to && date > filter.to) return false;
      return true;
    })
    .map(toAttendance);
}

export async function checkIn(
  gateway: SheetsGateway,
  params: {
    instanceId: string;
    employeePhone: string;
    at: string;
    lat: string;
    lng: string;
    photo: string;
    inGeofence: boolean;
    /** Phone of the manager who checks someone in for them. */
    by?: string;
  },
): Promise<{ ok: true; id: string; over?: { workers: number; headcount: number } } | { ok: false; error: string }> {
  // Look up the ShiftInstance to get the date
  const instanceRows = rowsToObjects(await gateway.readTab('ShiftInstances'));
  const instance = instanceRows.find(
    (o) => (o.id ?? '').trim() === params.instanceId,
  );
  if (!instance) {
    return { ok: false, error: 'instance not found' };
  }
  const date = (instance.date ?? '').trim();

  // Reject if already checked in (open row exists for this instance+phone)
  const attRows = rowsToObjects(await gateway.readTab('Attendance')).filter((o) => !isDeleted(o));
  const existing = attRows.find(
    (o) =>
      (o.instance_id ?? '').trim() === params.instanceId &&
      (o.employee_phone ?? '').trim() === params.employeePhone &&
      (o.status ?? '').trim() === 'open',
  );
  if (existing) {
    return { ok: false, error: 'already checked in' };
  }

  // One visit per shift: once checked out, the manager corrects mistakes (no second check-in).
  const finished = attRows.some(
    (o) =>
      (o.instance_id ?? '').trim() === params.instanceId &&
      (o.employee_phone ?? '').trim() === params.employeePhone &&
      ['closed', 'corrected'].includes((o.status ?? '').trim()),
  );
  if (finished) {
    return { ok: false, error: 'already finished' };
  }

  // One shift at a time: finish the open one before starting another. Only shifts started in the
  // last 24 h count — an old forgotten check-out is the manager's to fix and must not lock the worker out.
  const nowMs = Date.parse(params.at);
  const openElsewhere = attRows.some(
    (o) =>
      (o.employee_phone ?? '').trim() === params.employeePhone &&
      (o.status ?? '').trim() === 'open' &&
      (o.instance_id ?? '').trim() !== params.instanceId &&
      nowMs - Date.parse((o.check_in_at ?? '').trim()) < 24 * 3600_000,
  );
  if (openElsewhere) {
    return { ok: false, error: 'open elsewhere' };
  }

  // Headcount: an assigned worker is never turned away at the site (the manager assigned them).
  // Going over is reported back so the caller can tell the managers.
  const headcount = Number((instance.headcount ?? '').trim());
  let over: { workers: number; headcount: number } | undefined;
  if (Number.isFinite(headcount) && headcount > 0) {
    const workersOnInstance = new Set(
      attRows
        .filter((o) => (o.instance_id ?? '').trim() === params.instanceId && (o.employee_phone ?? '').trim() !== '')
        .map((o) => (o.employee_phone ?? '').trim()),
    );
    workersOnInstance.add(params.employeePhone);
    if (workersOnInstance.size > headcount) over = { workers: workersOnInstance.size, headcount };
  }

  const header = await ensureAttHeader(gateway);
  const id = 'att_' + crypto.randomUUID().slice(0, 8);

  const record: Record<string, string> = {
    id,
    instance_id: params.instanceId,
    employee_phone: params.employeePhone,
    date,
    check_in_at: params.at,
    check_in_lat: params.lat,
    check_in_lng: params.lng,
    check_in_photo: params.photo,
    check_in_in_geofence: params.inGeofence ? 'yes' : 'no',
    check_out_at: '',
    check_out_lat: '',
    check_out_lng: '',
    check_out_photo: '',
    check_out_in_geofence: '',
    hours: '',
    status: 'open',
    ...(params.by ? { edited_by: params.by, edited_at: new Date().toISOString() } : {}),
  };

  await gateway.appendRow('Attendance', objectToRow(record, header));
  return over ? { ok: true, id, over } : { ok: true, id };
}

export async function checkOut(
  gateway: SheetsGateway,
  params: {
    instanceId: string;
    employeePhone: string;
    at: string;
    lat: string;
    lng: string;
    photo: string;
    inGeofence: boolean;
    /** Scheduled start (ISO). Arriving early doesn't add paid time: hours count from here at the earliest. */
    paidFrom?: string;
  },
): Promise<{ ok: true; hours: string } | { ok: false; error: string }> {
  const rows = await gateway.readTab('Attendance');
  if (!rows.length) return { ok: false, error: 'no open check-in found' };

  const header = rows[0].map((h) => h.trim());
  const idxInstanceId = header.indexOf('instance_id');
  const idxPhone = header.indexOf('employee_phone');
  const idxStatus = header.indexOf('status');
  const idxCheckInAt = header.indexOf('check_in_at');

  const i = rows.findIndex(
    (r, idx) =>
      idx > 0 &&
      (r[idxInstanceId] ?? '').trim() === params.instanceId &&
      (r[idxPhone] ?? '').trim() === params.employeePhone &&
      (r[idxStatus] ?? '').trim() === 'open',
  );

  if (i < 0) return { ok: false, error: 'no open check-in found' };

  const checkInAt = (rows[i][idxCheckInAt] ?? '').trim();

  // Reject checkout less than 60 seconds after check-in
  const ci = Date.parse(checkInAt);
  const co = Date.parse(params.at);
  if (Number.isFinite(ci) && Number.isFinite(co) && co - ci < 60_000) {
    return { ok: false, error: 'too_soon' };
  }

  const from = params.paidFrom && Date.parse(params.paidFrom) > ci ? params.paidFrom : checkInAt;
  const hours = String(Math.max(0, hoursBetween(from, params.at)));

  const newRow = [...rows[i]];
  newRow[header.indexOf('check_out_at')] = params.at;
  newRow[header.indexOf('check_out_lat')] = params.lat;
  newRow[header.indexOf('check_out_lng')] = params.lng;
  newRow[header.indexOf('check_out_photo')] = params.photo;
  newRow[header.indexOf('check_out_in_geofence')] = params.inGeofence ? 'yes' : 'no';
  newRow[header.indexOf('hours')] = hours;
  newRow[idxStatus] = 'closed';

  await gateway.updateRow('Attendance', i + 1, newRow);
  return { ok: true, hours };
}

export async function adminCorrect(
  gateway: SheetsGateway,
  attendanceId: string,
  fields: { checkInAt?: string; checkOutAt?: string; hours?: string },
  /** Phone of who corrects it, kept on the record. */
  by?: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const rows = await gateway.readTab('Attendance');
  if (!rows.length) return { ok: false, error: 'attendance record not found' };

  const header = by ? await ensureAttHeader(gateway) : rows[0].map((h) => h.trim());
  const idxId = header.indexOf('id');
  const idxCheckInAt = header.indexOf('check_in_at');
  const idxCheckOutAt = header.indexOf('check_out_at');
  const idxHours = header.indexOf('hours');
  const idxStatus = header.indexOf('status');

  const i = rows.findIndex(
    (r, idx) => idx > 0 && (r[idxId] ?? '').trim() === attendanceId && (r[idxStatus] ?? '').trim() !== 'deleted',
  );

  if (i < 0) return { ok: false, error: 'attendance record not found' };

  const newRow = [...rows[i]];

  // Truthy guards, not `!== undefined`: an empty string must never blank an existing
  // timestamp (blanking a real check-in/check-out is never a valid correction).
  if (fields.checkInAt) newRow[idxCheckInAt] = fields.checkInAt;
  if (fields.checkOutAt) newRow[idxCheckOutAt] = fields.checkOutAt;

  // An explicit hours override always wins; otherwise recompute from both timestamps.
  if (fields.hours !== undefined) {
    newRow[idxHours] = fields.hours;
  } else if ((newRow[idxCheckInAt] ?? '') && (newRow[idxCheckOutAt] ?? '')) {
    newRow[idxHours] = String(hoursBetween(newRow[idxCheckInAt], newRow[idxCheckOutAt]));
  }

  newRow[idxStatus] = 'corrected';
  if (by) {
    while (newRow.length < header.length) newRow.push('');
    newRow[header.indexOf('edited_by')] = by;
    newRow[header.indexOf('edited_at')] = new Date().toISOString();
  }

  await gateway.updateRow('Attendance', i + 1, newRow);
  return { ok: true };
}

/** Takes a record out of every list, report and payroll. The row stays with who deleted it and when. */
export async function deleteAttendance(gateway: SheetsGateway, attendanceId: string, by: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const header = await ensureAttHeader(gateway);
  const rows = await gateway.readTab('Attendance');
  const col = (c: string) => header.indexOf(c);
  const i = rows.findIndex((r, idx) => idx > 0 && (r[col('id')] ?? '').trim() === attendanceId && (r[col('status')] ?? '').trim() !== 'deleted');
  if (!attendanceId || i < 0) return { ok: false, error: 'attendance record not found' };
  const row = [...rows[i]];
  while (row.length < header.length) row.push('');
  row[col('status')] = 'deleted';
  row[col('deleted_by')] = by;
  row[col('deleted_at')] = new Date().toISOString();
  await gateway.updateRow('Attendance', i + 1, row);
  return { ok: true };
}

/** A manager-entered visit for a worker who never checked in: both times, status 'corrected'. Refused if the worker already has a record for this shift. */
export async function createCorrected(
  gateway: SheetsGateway,
  params: { instanceId: string; employeePhone: string; date: string; checkInAt: string; checkOutAt: string; by?: string },
): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const existing = rowsToObjects(await gateway.readTab('Attendance')).find(
    (o) => !isDeleted(o) && (o.instance_id ?? '').trim() === params.instanceId && (o.employee_phone ?? '').trim() === params.employeePhone,
  );
  if (existing) return { ok: false, error: `already has a record for this shift: ${(existing.id ?? '').trim()}` };
  const header = await ensureAttHeader(gateway);
  const id = 'att_' + crypto.randomUUID().slice(0, 8);
  await gateway.appendRow('Attendance', objectToRow({
    id, instance_id: params.instanceId, employee_phone: params.employeePhone, date: params.date,
    check_in_at: params.checkInAt, check_out_at: params.checkOutAt,
    hours: String(hoursBetween(params.checkInAt, params.checkOutAt)), status: 'corrected',
    ...(params.by ? { edited_by: params.by, edited_at: new Date().toISOString() } : {}),
  }, header));
  return { ok: true, id };
}

/** Closes many records in one read of the tab: sets check-out, recomputes hours, marks corrected. Records already closed or missing are skipped. */
export async function closeOpenMany(
  gateway: SheetsGateway,
  fixes: Array<{ id: string; checkOutAt: string }>,
): Promise<{ closed: string[]; skipped: string[] }> {
  const rows = await gateway.readTab('Attendance');
  const header = (rows[0] ?? []).map((h) => h.trim());
  const [iId, iIn, iOut, iHours, iStatus] = ['id', 'check_in_at', 'check_out_at', 'hours', 'status'].map((c) => header.indexOf(c));
  const at = new Map(rows.map((r, idx) => [(r[iId] ?? '').trim(), idx] as const).filter(([, idx]) => idx > 0));
  const closed: string[] = [];
  const skipped: string[] = [];
  const todo: Array<() => Promise<void>> = [];
  for (const f of fixes) {
    const i = at.get(f.id);
    const row = i === undefined ? undefined : [...rows[i]];
    if (!row || !row[iIn] || row[iOut] || !f.checkOutAt || row[iStatus] === 'deleted') { skipped.push(f.id); continue; }
    row[iOut] = f.checkOutAt;
    row[iHours] = String(hoursBetween(row[iIn], f.checkOutAt));
    row[iStatus] = 'corrected';
    todo.push(() => gateway.updateRow('Attendance', i! + 1, row));
    closed.push(f.id);
  }
  for (let k = 0; k < todo.length; k += 25) await Promise.all(todo.slice(k, k + 25).map((t) => t()));
  return { closed, skipped };
}
