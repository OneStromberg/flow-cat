import { todayISO } from '@scourage/worklog-core';

/**
 * LOCAL DEVELOPMENT ONLY: fake demo data for `STORAGE_BACKEND=memory` (see memory-storage.ts).
 * Every name, phone, ID, address and company here is invented. Dates are relative to "now",
 * so the app always has shifts last week, today and over the next two weeks.
 */

const TZ = 'Asia/Jerusalem';
const ADMIN_PHONE = '972500000001';
const WEEKDAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;

type Row = Record<string, string>;
const table = (columns: string[], rows: Row[]): string[][] => [columns, ...rows.map((r) => columns.map((c) => r[c] ?? ''))];

// ── Date helpers (Israel time) ─────────────────────────────────────────────────

function addDays(iso: string, n: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
const weekday = (iso: string) => WEEKDAY_NAMES[new Date(`${iso}T00:00:00Z`).getUTCDay()];
const compact = (iso: string) => iso.replaceAll('-', '');

/** Israel local date + HH:MM → UTC ISO timestamp (handles summer time). */
function israelToIso(date: string, time: string, plusMinutes = 0): string {
  const [h, m] = time.split(':').map(Number);
  const wall = Date.UTC(+date.slice(0, 4), +date.slice(5, 7) - 1, +date.slice(8, 10), h, m + plusMinutes);
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(new Date(wall));
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  const shown = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'));
  return new Date(wall - (shown - wall)).toISOString();
}

/** Valid Israeli ID: 8 digits + check digit. */
function teudatZeut(base8: string): string {
  const sum = [...base8].reduce((s, ch, i) => {
    const n = Number(ch) * (i % 2 === 0 ? 1 : 2);
    return s + (n > 9 ? n - 9 : n);
  }, 0);
  return base8 + String((10 - (sum % 10)) % 10);
}

// ── Static mock entities ──────────────────────────────────────────────────────

const PLACES: Row[] = [
  { place_name: 'Demo Site A', lat: '32.0853', lng: '34.7818', address: 'Rothschild Blvd 1, Tel Aviv', client: 'Demo Client', geofence_radius_m: '100', base_rate: '45', contact_name: 'Dana Levi', contact_phone: '050-0000100', arrive_early_mins: '15' },
  { place_name: 'Demo Site B', lat: '31.7683', lng: '35.2137', address: 'Jaffa St 10, Jerusalem', client: 'Demo Client', geofence_radius_m: '100', base_rate: '47' },
  { place_name: 'קניון הדקל', lat: '31.9730', lng: '34.7925', address: 'שדרות הדקל 5, ראשון לציון', client: 'הדקל נכסים בע"מ', geofence_radius_m: '150', base_rate: '48', required_attributes: 'car', contact: 'משה, 050-0000101', grace_mins: '15' },
  { place_name: 'מרכז רפואי שקד', lat: '31.8014', lng: '34.6435', address: 'רחוב השקד 12, אשדוד', client: 'שקד רפואה', geofence_radius_m: '200', base_rate: '50', notes: 'כניסה דרך הלובי הראשי' },
  { place_name: 'Tech Park Herzliya', lat: '32.1663', lng: '34.8436', address: 'Hamenofim St 3, Herzliya', client: 'Park Holdings', geofence_radius_m: '120', base_rate: '55', contact: 'Dana, 050-0000102' },
  { place_name: 'בניין משרדים אלון', lat: '32.0700', lng: '34.7940', address: 'דרך מנחם בגין 100, תל אביב', client: 'אלון מגדלים', geofence_radius_m: '100', base_rate: '46', grace_mins: '5' },
  { place_name: 'Склад Север', lat: '32.7940', lng: '35.0007', address: 'Ha-Histadrut 40, Haifa', client: 'North Logistics', geofence_radius_m: '250', active: 'no', notes: 'Contract ended' },
];

const CITIES = ['תל אביב-יפו', 'ירושלים', 'ראשון לציון', 'אשדוד', 'הרצליה', 'חיפה', 'נתניה', 'בת ים'];

interface MockWorker { local: string; name: string; role: 'admin' | 'manager' | 'worker'; gender: string; lang: string; city: string; places: string; extra?: Row }
const MOCK_WORKERS: MockWorker[] = [
  { local: '0500000011', name: 'Мария Коваленко', role: 'worker', gender: 'female', lang: 'ru', city: 'אשדוד', places: 'מרכז רפואי שקד,קניון הדקל', extra: { birthdate: '1990-04-12', transportation: 'car', hebrew_level: 'mid', schedule: 'days' } },
  { local: '0500000004', name: 'יוסי כהן', role: 'manager', gender: 'male', lang: 'he', city: 'תל אביב-יפו', places: 'Demo Site A,בניין משרדים אלון,Tech Park Herzliya', extra: { birthdate: '1984-09-30', transportation: 'car', hebrew_level: 'read_write', schedule: 'all' } },
  { local: '0500000005', name: 'Алексей Петров', role: 'worker', gender: 'male', lang: 'ru', city: 'ירושלים', places: 'Demo Site B', extra: { birthdate: '1979-01-05', transportation: 'nothing', hebrew_level: 'speaks_good', schedule: 'nights', pay_structure: 'hourly', pay_rate: '52' } },
  { local: '0500000006', name: 'נועה לוי', role: 'worker', gender: 'female', lang: 'he', city: 'ראשון לציון', places: 'מרכז רפואי שקד,קניון הדקל', extra: { birthdate: '1998-07-21', transportation: 'electric_bicycle', hebrew_level: 'read_write', schedule: 'days' } },
  { local: '0500000007', name: 'Daniel Brown', role: 'worker', gender: 'male', lang: 'en', city: 'הרצליה', places: 'Tech Park Herzliya,Demo Site A', extra: { birthdate: '1995-11-02', transportation: 'car', hebrew_level: 'badly', schedule: 'days' } },
  { local: '0500000008', name: 'Ольга Смирнова', role: 'worker', gender: 'female', lang: 'ru', city: 'בת ים', places: 'Demo Site A', extra: { active: 'no', birthdate: '1969-03-17', hebrew_level: 'none' } },
  { local: '0500000009', name: 'אבי מזרחי', role: 'worker', gender: 'male', lang: 'he', city: 'נתניה', places: 'בניין משרדים אלון,קניון הדקל', extra: { birthdate: '1988-12-08', transportation: 'car', hebrew_level: 'read_write', schedule: 'all', pay_type: 'amount', pay_amount: '2000' } },
  { local: '0500000010', name: 'Игорь Волков', role: 'worker', gender: 'male', lang: 'ru', city: 'חיפה', places: 'בניין משרדים אלון,Demo Site B', extra: { birthdate: '1992-06-25', transportation: 'nothing', hebrew_level: 'mid', schedule: 'nights' } },
];
const phoneOf = (local: string) => '972' + local.slice(1);
const DEMO_GUARD = '972500000002';
const MARIA = phoneOf('0500000011'), YOSSI = phoneOf('0500000004'), ALEXEY = phoneOf('0500000005'), NOA = phoneOf('0500000006');
const DANIEL = phoneOf('0500000007'), AVI = phoneOf('0500000009'), IGOR = phoneOf('0500000010');
/** WhatsApp listening notes by MOCK_WORKERS index (workers without one are not listened to). */
const WA_NOTES: Record<number, string> = {
  0: 'Пишет о подменах в группе', 1: 'מאשר החלפות משמרות', 2: 'Reports late arrivals', 3: 'שואלת על משמרות פנויות', 6: 'Night shift handovers',
};
/** Who can be put on shifts (active workers and the manager). */
const ROTA = [DEMO_GUARD, MARIA, ALEXEY, NOA, DANIEL, AVI, IGOR, YOSSI];

interface MockTemplate { id: string; location: string; label: string; days: string[]; start: string; end: string; headcount: number; active?: boolean; extra?: Row }
const TEMPLATES: MockTemplate[] = [
  { id: 'tpl_m01', location: 'Demo Site A', label: 'Morning', days: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu'], start: '07:00', end: '15:00', headcount: 1 },
  { id: 'tpl_m02', location: 'Demo Site A', label: 'Evening', days: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu'], start: '15:00', end: '23:00', headcount: 1 },
  { id: 'tpl_m03', location: 'Demo Site B', label: 'Night', days: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], start: '23:00', end: '07:00', headcount: 1 },
  { id: 'tpl_m04', location: 'קניון הדקל', label: 'שומר כניסה', days: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri'], start: '08:00', end: '16:00', headcount: 2, extra: { rate: '50', instructions: 'בדיקת תיקים בכניסה הראשית' } },
  { id: 'tpl_m05', location: 'קניון הדקל', label: 'אחמ"ש', days: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu'], start: '16:00', end: '23:00', headcount: 1 },
  { id: 'tpl_m06', location: 'מרכז רפואי שקד', label: 'מאבטח לובי', days: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], start: '06:00', end: '14:00', headcount: 1, extra: { instructions: 'Check visitor badges', selfie_start: 'yes' } },
  { id: 'tpl_m07', location: 'Tech Park Herzliya', label: 'Gate 2', days: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'], start: '09:00', end: '17:00', headcount: 1, extra: { rate: '55', selfie_start: 'yes', selfie_end: 'yes' } },
  { id: 'tpl_m08', location: 'בניין משרדים אלון', label: 'Ночной обход', days: ['Fri', 'Sat'], start: '20:00', end: '08:00', headcount: 1 },
  { id: 'tpl_m09', location: 'Demo Site B', label: 'Old weekend shift', days: ['Sat'], start: '10:00', end: '18:00', headcount: 1, active: false },
];
/** Standing (recurring) assignments: template → worker. */
const RECURRING: [string, string][] = [
  ['tpl_m01', DEMO_GUARD], ['tpl_m03', ALEXEY], ['tpl_m04', MARIA], ['tpl_m06', NOA], ['tpl_m07', DANIEL], ['tpl_m08', IGOR],
];

// ── Builder ───────────────────────────────────────────────────────────────────

/** Workers columns the mock rows use beyond the base demo headers. */
export const WORKER_MOCK_COLUMNS = ['pay_structure', 'pay_rate', 'last_seen', 'wa_listen', 'wa_matched', 'wa_listen_by', 'wa_listen_at', 'wa_note'];

/** Tables to merge into the memory seed. `workers` are extra Workers rows as objects. */
export function buildMockData(now: Date): { workers: Row[]; tables: Record<string, string[][]> } {
  const today = todayISO(TZ, now);
  const nowMs = now.getTime();
  const stamp = (daysAgo: number, time = '09:00') => israelToIso(addDays(today, -daysAgo), time);

  const workers: Row[] = MOCK_WORKERS.map((w, i) => ({
    phone: phoneOf(w.local), name: w.name, places: w.places, active: 'yes', teudat_zeut: teudatZeut(w.local.slice(2)),
    admin: '', role: w.role, city: w.city, gender: w.gender, lang: w.lang,
    last_seen: i % 3 === 2 ? '' : stamp(i % 4, '18:30'),
    ...(WA_NOTES[i] ? { wa_listen: 'yes', wa_matched: i % 2 ? 'yes' : '', wa_listen_by: ADMIN_PHONE, wa_listen_at: stamp(15 - i), wa_note: WA_NOTES[i] } : {}),
    ...w.extra,
  }));

  // Shift instances for the past week and the next two weeks.
  const instances: Row[] = [];
  for (let d = -7; d <= 14; d++) {
    const date = addDays(today, d);
    for (const t of TEMPLATES) {
      if (t.active === false || !t.days.includes(weekday(date))) continue;
      instances.push({
        id: `${t.id}_${compact(date)}_${t.start.replace(':', '')}`, template_id: t.id, location: t.location,
        date, start: t.start, end: t.end, headcount: String(t.headcount), status: 'scheduled', generated_at: stamp(30),
      });
    }
  }
  const future = instances.filter((i) => i.date > today);
  for (const n of [2, 9, 17]) if (future[n]) future[n].status = 'cancelled';

  // Assignments: recurring workers on their templates, the rest filled from the rota,
  // one worker per day at most, and every fifth extra slot left open.
  const tplById = new Map(TEMPLATES.map((t) => [t.id, t]));
  const recurringByTpl = new Map(RECURRING);
  const busy = new Map<string, Set<string>>();
  const assignments: Row[] = [];
  // Hold each regular for their own shift, so the rota never books them elsewhere that day
  // (the app re-adds the regular on read, which would double-book them).
  const reserved = new Map<string, Set<string>>();
  for (const inst of instances) {
    const regular = recurringByTpl.get(inst.template_id);
    if (regular && inst.status !== 'cancelled') reserved.set(inst.date, (reserved.get(inst.date) ?? new Set<string>()).add(regular));
  }
  let rota = 0, slot = 0;
  for (const inst of instances) {
    if (inst.status === 'cancelled') continue;
    const day = busy.get(inst.date) ?? new Set<string>();
    busy.set(inst.date, day);
    const headcount = tplById.get(inst.template_id)!.headcount;
    const regular = recurringByTpl.get(inst.template_id);
    const picked: { phone: string; source: string }[] = [];
    if (regular && !day.has(regular)) picked.push({ phone: regular, source: 'recurring' });
    while (picked.length < headcount) {
      if (++slot % 5 === 0) break; // leave this slot unfilled
      const free = ROTA.map((_, k) => ROTA[(rota + k) % ROTA.length]).find((p) => !day.has(p) && !reserved.get(inst.date)?.has(p) && !picked.some((x) => x.phone === p));
      if (!free) break;
      rota = (ROTA.indexOf(free) + 1) % ROTA.length;
      picked.push({ phone: free, source: 'manual' });
    }
    for (const p of picked) {
      day.add(p.phone);
      const upcoming = inst.date >= today;
      assignments.push({
        instance_id: inst.id, employee_phone: p.phone, source: p.source, status: 'assigned',
        assigned_at: stamp(10), assigned_by: p.source === 'recurring' ? 'system' : YOSSI,
        confirmed: upcoming && assignments.length % 3 === 0 ? 'yes' : '',
        confirmed_at: upcoming && assignments.length % 3 === 0 ? stamp(1, '20:00') : '',
      });
    }
  }

  // Attendance: past shifts closed (a few late, one outside the geofence, one corrected),
  // every sixth past shift missed (→ alert), and one shift in progress right now.
  const placeByName = new Map(PLACES.map((p) => [p.place_name, p]));
  const instById = new Map(instances.map((i) => [i.id, i]));
  const attendance: Row[] = [];
  const alerts: Row[] = [];
  let pastIdx = 0;
  for (const a of assignments) {
    const inst = instById.get(a.instance_id)!;
    const startMs = Date.parse(israelToIso(inst.date, inst.start));
    const overnight = inst.end <= inst.start;
    const endMs = Date.parse(israelToIso(overnight ? addDays(inst.date, 1) : inst.date, inst.end));
    if (startMs > nowMs) continue;
    const place = placeByName.get(inst.location)!;
    const n = pastIdx++;
    const id = `att_m${String(attendance.length + 1).padStart(3, '0')}`;
    const coords = (off: number) => ({ lat: (Number(place.lat) + off).toFixed(5), lng: (Number(place.lng) + off).toFixed(5) });
    if (endMs > nowMs) {
      const c = coords(0.0001);
      attendance.push({
        id, instance_id: inst.id, employee_phone: a.employee_phone, date: inst.date,
        check_in_at: new Date(startMs + 3 * 60_000).toISOString(), check_in_lat: c.lat, check_in_lng: c.lng, check_in_in_geofence: 'yes', status: 'open',
      });
      continue;
    }
    if (n % 6 === 5) {
      alerts.push({ instance_id: inst.id, employee_phone: a.employee_phone, type: 'in', sent_at: new Date(startMs + 15 * 60_000).toISOString() });
      continue;
    }
    const lateMin = n % 4 === 1 ? 12 : -4;
    const outside = n % 9 === 4;
    const inAt = startMs + lateMin * 60_000;
    const outAt = endMs + (n % 3) * 5 * 60_000;
    const cin = coords(outside ? 0.004 : 0.0002), cout = coords(0.0001);
    attendance.push({
      id, instance_id: inst.id, employee_phone: a.employee_phone, date: inst.date,
      check_in_at: new Date(inAt).toISOString(), check_in_lat: cin.lat, check_in_lng: cin.lng, check_in_in_geofence: outside ? 'no' : 'yes',
      check_out_at: new Date(outAt).toISOString(), check_out_lat: cout.lat, check_out_lng: cout.lng, check_out_in_geofence: 'yes',
      hours: ((outAt - inAt) / 3_600_000).toFixed(2), status: n === 7 ? 'corrected' : 'closed',
    });
  }

  // Cover requests on upcoming assigned shifts (a worker asked for the day off).
  const upcomingAssigned = assignments.filter((a) => instById.get(a.instance_id)!.date > today);
  const covers: Row[] = upcomingAssigned.filter((_, i) => i % 7 === 3).slice(0, 6).map((a, i) => ({
    id: `cv_m0${i + 1}`, instance_id: a.instance_id, freed_phone: a.employee_phone, source: i % 2 ? 'manager' : `call:call_m0${i + 1}`,
    status: i < 2 ? 'filled' : 'open', filled_by: i < 2 ? (a.employee_phone === AVI ? IGOR : AVI) : '',
    created_at: stamp(2 - (i % 2)), filled_at: i < 2 ? stamp(0, '08:15') : '',
  }));

  const calls: Row[] = [
    { reason: 'running_late', name: 'Мария', phone: MARIA, lang: 'ru', urgency: 'high', loc: 'Ашдод, в автобусе', summary: 'Опаздывает на 15 минут — автобус застрял в пробке.' },
    { reason: 'cant_reach_location', name: 'Daniel', phone: DANIEL, lang: 'en', urgency: 'high', loc: 'Herzliya Pituach', summary: 'Gate 2 is locked, cannot reach the guard booth.' },
    { reason: 'day_off_request', name: 'נועה', phone: NOA, lang: 'he', urgency: 'normal', loc: 'ראשון לציון', summary: 'מבקשת יום חופש ביום חמישי — תור לרופא.' },
    { reason: 'new_caller', name: 'Сергей', phone: '', lang: 'ru', urgency: 'normal', loc: 'Бат-Ям', summary: 'Ищет работу охранником, есть лицензия на оружие.' },
    { reason: 'other', name: 'אבי', phone: AVI, lang: 'he', urgency: 'normal', loc: 'נתניה', summary: 'שאלה לגבי תלוש שכר של החודש.' },
    { reason: 'spam', name: '', phone: '', lang: 'en', urgency: 'low', loc: '', summary: 'Robocall about an extended car warranty.' },
  ].map((c, i) => {
    const caller = c.phone ? '+' + c.phone : `+97250000099${i}`;
    return {
      id: `call_m0${i + 1}`, created_at: stamp(i, '10:0' + i), started_at: stamp(i, '10:0' + i), ended_at: stamp(i, '10:0' + (i + 2)),
      ended_reason: 'customer-ended-call', caller_id: caller, caller_name: c.name, callback_number: caller, current_location: c.loc,
      call_reason: c.reason, language: c.lang, urgency: c.urgency, reason_details: c.summary, summary: c.summary,
      is_spam: c.reason === 'spam' ? 'true' : 'false', worker_phone: c.phone, transcript: `AI: Hello, FlowCat.\nCaller: ${c.summary}`,
    };
  });

  const leave: Row[] = [
    { employee_phone: NOA, type: 'vacation', from: addDays(today, 6), to: addDays(today, 8), status: 'pending', reason: 'חופשה משפחתית' },
    { employee_phone: MARIA, type: 'sick', from: addDays(today, -3), to: addDays(today, -2), status: 'approved', reason: 'Болела, есть справка' },
    { employee_phone: DANIEL, type: 'unpaid', from: addDays(today, 12), to: addDays(today, 12), status: 'pending', reason: 'Moving apartments' },
    { employee_phone: AVI, type: 'vacation', from: addDays(today, 20), to: addDays(today, 27), status: 'approved', reason: 'טיול לחו"ל' },
    { employee_phone: IGOR, type: 'vacation', from: addDays(today, 2), to: addDays(today, 3), status: 'denied', reason: 'Свадьба друга' },
    { employee_phone: ALEXEY, type: 'sick', from: today, to: today, status: 'pending', reason: 'Температура' },
  ].map((l, i) => ({ id: `lv_m0${i + 1}`, ...l, created_by: l.employee_phone, created_at: stamp(5 - i) }));

  const adjustments: Row[] = [
    { employee_phone: MARIA, date: addDays(today, -6), type: 'bonus', amount: '150', reason: 'Extra shift on short notice' },
    { employee_phone: ALEXEY, date: addDays(today, -5), type: 'bonus', amount: '200', reason: 'Ночные смены — премия' },
    { employee_phone: DANIEL, date: addDays(today, -4), type: 'penalty', amount: '50', reason: 'Late check-in twice' },
    { employee_phone: NOA, date: addDays(today, -3), type: 'bonus', amount: '100', reason: 'מחמאה מהלקוח' },
    { employee_phone: IGOR, date: addDays(today, -2), type: 'penalty', amount: '80', reason: 'Не отметился на выходе' },
    { employee_phone: AVI, date: addDays(today, -1), type: 'bonus', amount: '120', reason: 'החלפה דחופה' },
  ].map((a, i) => ({ id: `adj_m0${i + 1}`, ...a, created_by: ADMIN_PHONE, created_at: stamp(6 - i, '17:00') }));

  const smsTemplates: Row[] = [
    { lang: 'ru', text: 'Привет, {name}! Тебя приглашают в FlowCat — приложение для смен. Ссылка: {link}' },
    { lang: 'he', text: 'שלום {name}! הוזמנת ל-FlowCat — אפליקציית המשמרות. קישור: {link}' },
    { lang: 'en', text: 'Hi {name}! You are invited to FlowCat, the shifts app. Open: {link}' },
  ].map((t) => ({ ...t, updated_by: ADMIN_PHONE, updated_at: stamp(14) }));

  const smsLog: Row[] = [
    [MARIA, 'sent', '1'], [NOA, 'sent', '2'], [DANIEL, 'failed', '0'], [AVI, 'sent', '1'], [IGOR, 'throttled', '0'], [ALEXEY, 'capped', '0'],
  ].map(([phone, status, segments], i) => ({ at: stamp(i + 1, '11:30'), phone, kind: 'invite', status, segments }));

  const waGroups: Row[] = [
    ['Охрана — Север', 'Main group for Haifa sites'], ['משמרות תל אביב', 'מנהלים + שומרים'], ['Tech Park guards', ''],
    ['קניון הדקל — צוות', 'Shift swaps'], ['FlowCat managers', 'Managers only'],
  ].map(([name, note], i) => ({ jid: `12036300000000000${i + 1}@g.us`, name, note, by: ADMIN_PHONE, at: stamp(20 - i) }));

  const workLogs: Row[] = [
    [MARIA, 'Мария Коваленко', 'מרכז רפואי שקד', 6, '06:00', '14:00', '8', 'yes'],
    [NOA, 'נועה לוי', 'קניון הדקל', 5, '08:00', '16:30', '8.5', 'yes'],
    [DANIEL, 'Daniel Brown', 'Tech Park Herzliya', 4, '09:00', '17:00', '8', ''],
    [AVI, 'אבי מזרחי', 'בניין משרדים אלון', 3, '20:00', '08:00', '12', ''],
    [IGOR, 'Игорь Волков', 'Demo Site B', 2, '23:00', '07:00', '8', ''],
    [DEMO_GUARD, 'Demo Guard', 'Demo Site A', 1, '07:00', '15:00', '8', ''],
  ].map(([phone, name, place, ago, start, end, hours, locked], i) => ({
    logged_at: stamp(Number(ago) - 1, '08:00'), phone: String(phone), name: String(name), id: `wl_m0${i + 1}`, place: String(place),
    date: addDays(today, -Number(ago)), start: String(start), end: String(end), hours: String(hours), locked: String(locked),
  }));

  return {
    workers,
    tables: {
      Places: table(['place_name', 'active', 'lat', 'lng', 'place_id', 'address', 'client', 'geofence_radius_m', 'contact', 'base_rate', 'required_attributes', 'notes', 'grace_mins', 'contact_name', 'contact_phone', 'arrive_early_mins'],
        PLACES.map((p) => ({ active: 'yes', ...p }))),
      Cities: table(['city_name'], CITIES.map((city_name) => ({ city_name }))),
      ShiftTemplates: table(['id', 'location', 'label', 'days', 'start', 'end', 'headcount', 'valid_from', 'valid_to', 'active', 'rate', 'instructions', 'day_times', 'selfie_start', 'selfie_end'],
        TEMPLATES.map((t) => ({ id: t.id, location: t.location, label: t.label, days: t.days.join(','), start: t.start, end: t.end, headcount: String(t.headcount), valid_from: addDays(today, -30), active: t.active === false ? 'no' : 'yes', ...t.extra }))),
      ShiftInstances: table(['id', 'template_id', 'location', 'date', 'start', 'end', 'headcount', 'status', 'generated_at'], instances),
      RecurringAssignments: table(['template_id', 'employee_phone', 'active', 'created_at'],
        RECURRING.map(([template_id, employee_phone]) => ({ template_id, employee_phone, active: 'yes', created_at: stamp(30) }))),
      ShiftAssignments: table(['instance_id', 'employee_phone', 'source', 'status', 'assigned_at', 'assigned_by', 'rate', 'confirmed', 'confirmed_at'], assignments),
      Attendance: table(['id', 'instance_id', 'employee_phone', 'date', 'check_in_at', 'check_in_lat', 'check_in_lng', 'check_in_photo', 'check_in_in_geofence',
        'check_out_at', 'check_out_lat', 'check_out_lng', 'check_out_photo', 'check_out_in_geofence', 'hours', 'status'], attendance),
      Alerts: table(['instance_id', 'employee_phone', 'type', 'sent_at'], alerts),
      CoverRequests: table(['id', 'instance_id', 'freed_phone', 'source', 'status', 'filled_by', 'created_at', 'filled_at'], covers),
      Calls: table(['id', 'created_at', 'started_at', 'ended_at', 'ended_reason', 'caller_id', 'caller_name', 'callback_number', 'current_location', 'call_reason',
        'language', 'urgency', 'reason_details', 'summary', 'is_spam', 'worker_phone', 'transcript', 'recording_url'], calls),
      Leave: table(['id', 'employee_phone', 'type', 'from', 'to', 'status', 'reason', 'created_by', 'created_at'], leave),
      Adjustments: table(['id', 'employee_phone', 'date', 'type', 'amount', 'reason', 'created_by', 'created_at'], adjustments),
      SmsTemplates: table(['lang', 'text', 'updated_by', 'updated_at'], smsTemplates),
      SmsLog: table(['at', 'phone', 'kind', 'status', 'segments'], smsLog),
      WaGroups: table(['jid', 'name', 'note', 'by', 'at'], waGroups),
      WorkLogs: table(['logged_at', 'phone', 'name', 'id', 'place', 'date', 'start', 'end', 'hours', 'locked'], workLogs),
    },
  };
}
