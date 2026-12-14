import { rowsToObjects, type SheetsGateway } from '@scourage/sheets-helper';
import {
  listWorkers, listInstances, listAssignments, listCalls, listTemplates, listRecurring, listLeave, isOnLeave, instancesOverlap, loadReadiness,
  normalizePhone, todayISO, CALL_REASON_LABEL, listAttendance, listManualEntries, shiftAttendance, listPlaces, createInvite, updateWorkerCells, type Worker,
} from '@scourage/worklog-core';
import { tellManagers, iso } from '../tell-managers';
import { loadCallerContext } from '../caller-context';
import { loadHoursData } from '../data/worker-hours';
import { addDaysISO } from '../data/worker-checkin';
import { proposeAction, AGENT_KINDS, localTime, shiftBounds, type TemplateSpec, type PlaceSpec } from './actions';

/**
 * Tools the Hermes agent gets over MCP. Reads are free; create_worker adds an invited worker (and tells the group); every other write is propose_action, which a manager
 * approves with a tap. Never return ID numbers (teudat zeut), passwords or invite codes.
 */
type Args = Record<string, unknown>;
interface Tool {
  name: string;
  description: string;
  inputSchema: { type: 'object'; properties: Record<string, unknown>; required?: string[] };
  run: (gw: SheetsGateway, a: Args, tz: string) => Promise<unknown>;
}

const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
const DATE = { type: 'string', description: 'YYYY-MM-DD (Israel), or the word today / tomorrow / yesterday — prefer the word, FlowCat works the date out' };
const isDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s);
const REL: Record<string, number> = { today: 0, tomorrow: 1, yesterday: -1, 'сегодня': 0, 'завтра': 1, 'вчера': -1 };
/** The model keeps getting "today" wrong by a day: let it pass the word and resolve it here, in Israel time. */
const resolveDate = (v: unknown, tz: string) => { const s = str(v).toLowerCase(); return s in REL ? addDaysISO(todayISO(tz), REL[s]) : s; };
const WD = ['воскресенье', 'понедельник', 'вторник', 'среда', 'четверг', 'пятница', 'суббота'];
/** "суббота 06.12 (сегодня)" — next to every date, so the model never has to work out a weekday. */
export function dayOf(d: string, tz: string): string {
  if (!isDate(d)) return '';
  const t = todayISO(tz);
  const rel = d === t ? ' (сегодня)' : d === addDaysISO(t, 1) ? ' (завтра)' : d === addDaysISO(t, -1) ? ' (вчера)' : '';
  return `${WD[new Date(`${d}T12:00:00Z`).getUTCDay()]} ${d.slice(8, 10)}.${d.slice(5, 7)}${rel}`;
}

type Usage = { lastIn: Map<string, string>; pushOn: Set<string> };

/** Last check-in and push state per phone, read once per tool call. */
async function appUsage(gw: SheetsGateway): Promise<Usage> {
  const [att, push] = await Promise.all([
    gw.readTab('Attendance').then(rowsToObjects),
    gw.readTab('PushSubscriptions').then(rowsToObjects).catch(() => [] as Record<string, string>[]),
  ]);
  const lastIn = new Map<string, string>();
  for (const a of att) {
    const p = normalizePhone(a.employee_phone ?? '');
    if (a.check_in_at && a.check_in_at > (lastIn.get(p) ?? '')) lastIn.set(p, a.check_in_at);
  }
  return { lastIn, pushOn: new Set(push.filter((x) => (x.active ?? 'yes') !== 'no').map((x) => normalizePhone(x.phone ?? ''))) };
}

const usageOf = (w: Worker, u: Usage) => {
  const push = u.pushOn.has(w.phone);
  const ch = [push && 'push', w.telegramChatId && 'telegram', w.waMatched === 'yes' && 'whatsapp'].filter(Boolean);
  return {
    uses_app: !!(w.lastSeen || u.lastIn.has(w.phone) || push), last_check_in: u.lastIn.get(w.phone) ?? '', push_on: push,
    on_whatsapp: w.waMatched === 'yes' ? 'yes' : w.waMatched === 'no' ? 'no' : 'unknown',
    reachable_by: ch.join('+') || 'none',
  };
};

const brief = (w: Worker, u?: Usage) => ({
  name: w.name, phone: w.phone, active: w.active, role: w.role || (w.admin ? 'admin' : 'worker'), places: w.places,
  city: w.city ?? '', work_cities: w.workCities ?? [], hebrew: w.hebrewLevel ?? '', transport: w.transportation ?? '',
  lang: w.lang ?? '', app_last_seen: w.lastSeen ?? '', onboarding: w.onboarding || 'done', telegram_linked: !!w.telegramChatId,
  ...(u ? usageOf(w, u) : {}),
});

/** Minutes late at check-in / early at check-out against the planned shift. */
function vsPlan(s: { date: string; start: string; end: string } | undefined, inAt: string, outAt: string) {
  if (!s) return { late_min: null, left_early_min: null };
  const b = shiftBounds(s);
  const m = (ms: number) => Math.round(ms / 60_000);
  return { late_min: inAt ? m(Date.parse(inAt) - b.start) : null, left_early_min: outAt ? m(b.end - Date.parse(outAt)) : null };
}

function findWorkers(ws: Worker[], q: string): Worker[] {
  const p = normalizePhone(q);
  if (p && /\d{6}/.test(q)) return ws.filter((w) => w.phone === p);
  const s = q.toLowerCase();
  return ws.filter((w) => w.name.toLowerCase().includes(s));
}

/** Card fields shared by propose_action and do_action. */
const CARD_PROPS = {
    kind: { type: 'string', enum: [...AGENT_KINDS] },
    targets: { type: 'array', maxItems: 30, items: { type: 'object', properties: { phone: { type: 'string' }, instance_id: { type: 'string' } }, required: ['phone'] } },
    template: {
      type: 'object',
      properties: {
        place: { type: 'string' }, label: { type: 'string' }, valid_from: { type: 'string' }, valid_to: { type: 'string' }, headcount: { type: 'number' },
        schedule: { type: 'array', items: { type: 'object', properties: { days: { type: 'array', items: { type: 'integer' } }, start: { type: 'string' }, end: { type: 'string' } }, required: ['days', 'start', 'end'] } },
      },
      required: ['place', 'schedule', 'valid_from'],
    },
    template_id: { type: 'string' },
    instance_id: { type: 'string', description: 'for cancel_shift (from list_shifts)' },
    label: { type: 'string', description: 'for edit_template: the new name of the schedule' },
    schedule: { type: 'array', description: 'for edit_template: the FULL new week (all days, not only the added one), same format as template.schedule', items: { type: 'object', properties: { days: { type: 'array', items: { type: 'integer' } }, start: { type: 'string' }, end: { type: 'string' } }, required: ['days', 'start', 'end'] } },
    lang: { type: 'string', enum: ['ru', 'he', 'en'], description: 'for set_language' },
    message: { type: 'string', description: 'for message_worker (max 500 chars) and whatsapp_message (max 1000): exact text the worker gets' },
    sms_template: { type: 'object', properties: { lang: { type: 'string', enum: ['ru', 'he', 'en'] }, text: { type: 'string' } }, required: ['lang', 'text'] },
    place: {
      type: 'object', description: 'for add_place / edit_place / delete_place',
      properties: { ...Object.fromEntries(['name', 'new_name', 'address', 'lat', 'lng', 'client', 'contact', 'geofence_radius_m', 'grace_mins', 'notes'].map((k) => [k, { type: 'string' }])), active: { type: 'boolean', description: 'edit_place only: true = switch on, false = switch off' } },
      required: ['name'],
    },
    channel: { type: 'string', enum: ['sms', 'whatsapp'], description: 'for invite_to_app: sms (default) or whatsapp' },
    leave: { type: 'object', description: 'for mark_absent', properties: { type: { type: 'string', enum: ['sick', 'vacation', 'unpaid', 'other'] }, from: { type: 'string' }, to: { type: 'string' } }, required: ['type', 'from', 'to'] },
    attendance: { type: 'object', description: 'for fix_attendance: id (correct a record) OR phone + instance_id (new record for a worker who never checked in)', properties: { id: { type: 'string' }, phone: { type: 'string' }, instance_id: { type: 'string' }, check_in: { type: 'string' }, check_out: { type: 'string' } } },
    close: { type: 'object', description: 'for close_open_shifts', properties: { from: { type: 'string' }, to: { type: 'string' }, hours: { type: 'number' } }, required: ['from', 'to'] },
    reason: { type: 'string', description: 'Short reason in Russian, shown on the card' },
};

export const TOOLS: Tool[] = [
  {
    name: 'now',
    description: 'The current date, time and weekday in Israel, plus yesterday/today/tomorrow. Call it before saying any date or weekday; never work them out yourself. Every date in other tools comes with "day" — copy it, do not compute it.',
    inputSchema: { type: 'object', properties: {} },
    run: async (_gw, _a, tz) => {
      const t = todayISO(tz);
      return { now: localTime(new Date().toISOString()), today: dayOf(t, tz), yesterday: dayOf(addDaysISO(t, -1), tz), tomorrow: dayOf(addDaysISO(t, 1), tz), dates: { yesterday: addDaysISO(t, -1), today: t, tomorrow: addDaysISO(t, 1) } };
    },
  },
  {
    name: 'get_readiness',
    description: 'Who is ready for a date: per shift, each assigned worker is confirmed / declined / app (has the app, not answered) / noapp. Default: tomorrow.',
    inputSchema: { type: 'object', properties: { date: DATE } },
    run: async (gw, a, tz) => {
      const d = isDate(resolveDate(a.date, tz)) ? resolveDate(a.date, tz) : addDaysISO(todayISO(tz), 1);
      return { day: dayOf(d, tz), ...(await loadReadiness(gw, d)) };
    },
  },
  {
    name: 'list_shifts',
    description: 'Shifts between two dates (max 31 days) with assigned workers and their confirmation. Includes instance_id for propose_action. Place and worker names are mostly in HEBREW (e.g. ויקטורי הרצליה, ילנה רוגק) — to find one, pass query = part of the place name, worker name (as written in FlowCat) or phone; read every row before saying a shift does not exist.',
    inputSchema: { type: 'object', properties: { from: DATE, to: DATE, query: { type: 'string', description: 'optional: part of place / worker name, or phone' } }, required: ['from', 'to'] },
    run: async (gw, a, tz) => {
      const from = resolveDate(a.from, tz), to = resolveDate(a.to, tz);
      if (!isDate(from) || !isDate(to) || to < from || addDaysISO(from, 31) < to) throw new Error('from/to must be YYYY-MM-DD, at most 31 days apart');
      const [inst, asg, ws] = await Promise.all([listInstances(gw, { from, to }), listAssignments(gw), listWorkers(gw)]);
      const name = new Map(ws.map((w) => [w.phone, w.name]));
      const q = str(a.query).toLowerCase();
      const qPhone = q.replace(/\D/g, '').replace(/^0/, '');
      const hit = (i: { location: string; id: string }) => !q || i.location.toLowerCase().includes(q)
        || asg.some((x) => x.instanceId === i.id && ((name.get(x.employeePhone) ?? '').toLowerCase().includes(q) || (qPhone.length >= 6 && x.employeePhone.includes(qPhone))));
      return inst.filter((i) => i.status !== 'cancelled' && hit(i)).sort((x, y) => (x.date + x.start).localeCompare(y.date + y.start)).map((i) => ({
        instance_id: i.id, date: i.date, day: dayOf(i.date, tz), start: i.start, end: i.end, place: i.location, headcount: i.headcount,
        people: asg.filter((x) => x.instanceId === i.id).map((x) => ({ name: name.get(x.employeePhone) || x.employeePhone, phone: x.employeePhone, confirmed: x.confirmed || '' })),
      }));
    },
  },
  {
    name: 'get_worker',
    description: 'One worker by phone or (part of) name: profile (incl. gender, birthdate, age, preferred_shifts: days/nights/all), current/next/past shifts, places, hours this cycle and total, recent calls. Several matches → list to choose from.',
    inputSchema: { type: 'object', properties: { query: { type: 'string' } }, required: ['query'] },
    run: async (gw, a, tz) => {
      const found = findWorkers(await listWorkers(gw), str(a.query));
      const u = await appUsage(gw);
      if (found.length !== 1) return { matches: found.slice(0, 20).map((w) => brief(w, u)) };
      const w = found[0];
      const [ctx, hours] = await Promise.all([loadCallerContext(gw, w.phone, tz), loadHoursData(gw, w)]);
      return { ...brief(w, u), gender: w.gender ?? '', birthdate: w.birthdate ?? '', age: w.age ?? '', preferred_shifts: w.schedule ?? '', ...ctx, hours_current_cycle: +hours.openHours.toFixed(2), hours_total: +(hours.openHours + hours.lockedHours).toFixed(2) };
    },
  },
  {
    name: 'list_workers',
    description: 'All workers (active only unless all=true): name, phone, places, city, onboarding step, and app usage: uses_app (opened the app, checked in, or has push on), app_last_seen, last_check_in, push_on, telegram_linked, on_whatsapp (yes / no / unknown = not checked yet), reachable_by (any of push, telegram, whatsapp joined by +, e.g. push+telegram+whatsapp; none = no channel, a manager must call; invite_to_app fixes that).',
    inputSchema: { type: 'object', properties: { all: { type: 'boolean' } } },
    run: async (gw, a) => {
      const u = await appUsage(gw);
      return (await listWorkers(gw)).filter((w) => a.all === true || w.active).map((w) => brief(w, u));
    },
  },
  {
    name: 'free_workers',
    description: 'Who could take a shift: active, not already on an overlapping shift, not on approved leave. Those who list the shift\'s place come first.',
    inputSchema: { type: 'object', properties: { instance_id: { type: 'string' } }, required: ['instance_id'] },
    run: async (gw, a) => {
      const inst = await listInstances(gw, { from: '0000-01-01', to: '9999-12-31' });
      const shift = inst.find((i) => i.id === str(a.instance_id));
      if (!shift) throw new Error('shift not found');
      const [asg, ws, leave] = await Promise.all([listAssignments(gw), listWorkers(gw), listLeave(gw, { status: 'approved', from: shift.date, to: shift.date })]);
      const byId = new Map(inst.map((i) => [i.id, i]));
      const busy = new Set(asg.filter((x) => { const o = byId.get(x.instanceId); return o && o.status !== 'cancelled' && (o.id === shift.id || instancesOverlap(o, shift)); }).map((x) => x.employeePhone));
      const free = ws.filter((w) => w.active && !w.admin && !busy.has(w.phone) && !isOnLeave(leave, w.phone, shift.date));
      const u = await appUsage(gw);
      return free.map((w) => ({ ...brief(w, u), knows_place: w.places.includes(shift.location) })).sort((x, y) => Number(y.knows_place) - Number(x.knows_place));
    },
  },
  {
    name: 'list_attendance',
    description: 'Attendance between two dates (max 31 days), optionally for one worker (phone or part of name): ONE ROW PER ASSIGNED SHIFT that has started, plus anything recorded outside the schedule. recorded = app (checked in/out in the app) | manager (entered or corrected by a manager) | manual (hours the worker or a manager typed in by hand, matched to the shift by worker+date+place) | missing (assigned, nothing recorded — status "no record" after the shift ended) | extra (hand-typed hours matching no assigned shift). Times are Israel local "YYYY-MM-DD HH:MM"; check_out "" = never checked out. shift_time is the PLANNED shift (start–end). late_min = minutes after the planned start (negative = came early), left_early_min = minutes before the planned end (negative = stayed longer); null = no time or no shift. attendance_id is for propose_action fix_attendance; a missing row has none — enter it with fix_attendance {phone, instance_id, check_in, check_out}. A manual row already counts as entered: do not enter it again.',
    inputSchema: { type: 'object', properties: { from: DATE, to: DATE, query: { type: 'string' } }, required: ['from', 'to'] },
    run: async (gw, a, tz) => {
      const from = resolveDate(a.from, tz), to = resolveDate(a.to, tz);
      if (!isDate(from) || !isDate(to) || to < from || addDaysISO(from, 31) < to) throw new Error('from/to must be YYYY-MM-DD, at most 31 days apart');
      const ws = await listWorkers(gw);
      const only = str(a.query) ? new Set(findWorkers(ws, str(a.query)).map((w) => w.phone)) : null;
      const [att, inst, asg, manual] = await Promise.all([listAttendance(gw, { from, to }), listInstances(gw, { from, to }), listAssignments(gw), listManualEntries(gw, { from, to })]);
      const name = new Map(ws.map((w) => [w.phone, w.name]));
      const shift = new Map(inst.map((i) => [i.id, i]));
      const rows = shiftAttendance({ instances: inst, assignments: asg.filter((x) => shift.has(x.instanceId)), attendance: att, manual, now: Date.now(), tz });
      return rows.filter((r) => !only || only.has(r.phone)).reverse().map((r) => {
        const head = { date: r.date, day: dayOf(r.date, tz), name: name.get(r.phone) || r.phone, phone: r.phone, place: r.location, shift_time: r.instanceId ? `${r.start}–${r.end}` : '', instance_id: r.instanceId, recorded: r.source };
        if (r.attendance) {
          const a = r.attendance;
          return { attendance_id: a.id, ...head, check_in: localTime(a.checkInAt), check_out: localTime(a.checkOutAt), hours: a.hours, status: a.status, ...vsPlan(shift.get(a.instanceId), a.checkInAt, a.checkOutAt) };
        }
        if (r.manual) return { attendance_id: '', ...head, check_in: `${r.manual.date} ${r.manual.start}`.trim(), check_out: `${r.manual.date} ${r.manual.end}`.trim(), hours: r.manual.hours, status: 'manual' };
        return { attendance_id: '', ...head, check_in: '', check_out: '', hours: '', status: r.ended ? 'no record' : 'in progress, not checked in' };
      });
    },
  },
  {
    name: 'list_places',
    description: 'Places (objects) in FlowCat: exact name (use it everywhere), active, address, map link, client, contact, geofence_radius_m (check-in zone), grace_mins (late before an alarm), notes. All places, switched-off ones too (active=false). Change them with propose_action add_place / edit_place / delete_place.',
    inputSchema: { type: 'object', properties: {} },
    run: async (gw) => (await listPlaces(gw)).map((p) => ({
      name: p.name, active: p.active, address: p.address, map: p.lat && p.lng ? `https://maps.google.com/?q=${p.lat},${p.lng}` : '',
      client: p.client, contact: p.contact, geofence_radius_m: p.geofenceRadiusM, grace_mins: p.graceMins, notes: p.notes,
    })),
  },
  {
    name: 'list_templates',
    description: 'Recurring shift patterns (templates): id, place, label, days with times, valid from/to, and who is permanently on each.',
    inputSchema: { type: 'object', properties: {} },
    run: async (gw) => {
      const [tpls, rec, ws] = await Promise.all([listTemplates(gw), listRecurring(gw), listWorkers(gw)]);
      const name = new Map(ws.map((w) => [w.phone, w.name]));
      return tpls.filter((t) => t.active).map((t) => ({
        template_id: t.id, place: t.location, label: t.label, days: t.dayTimes.map((d) => `${d.day} ${d.start}-${d.end}`),
        valid_from: t.validFrom, valid_to: t.validTo, headcount: t.headcount,
        people: rec.filter((r) => r.templateId === t.id).map((r) => ({ phone: r.employeePhone, name: name.get(r.employeePhone) || r.employeePhone })),
      }));
    },
  },
  {
    name: 'recent_calls',
    description: 'Latest calls to the phone secretary (newest first): caller, matched worker, reason, urgency, summary.',
    inputSchema: { type: 'object', properties: { limit: { type: 'number', description: 'default 10, max 50' } } },
    run: async (gw, a) => {
      const n = Math.min(50, Math.max(1, Number(a.limit) || 10));
      return (await listCalls(gw)).filter((c) => !c.isSpam).slice(0, n).map((c) => ({
        at: c.startedAt || c.createdAt, caller: c.callerName, phone: c.callbackNumber || c.callerId, worker_phone: c.workerPhone,
        reason: CALL_REASON_LABEL[c.reason], urgency: c.urgency, summary: c.summary,
      }));
    },
  },
  {
    name: 'create_worker',
    description: 'Add a new worker (guard) to FlowCat right away, no card. They start as "invited": no ID number or password yet — they set those themselves from the invite link. '
      + 'Always a plain worker (managers/admins only via the admin panel). Returns {status:"created", id:<phone>} or {refused:"worker_exists", name} / {refused:"invalid_phone"} / {refused:"name_required"}. '
      + 'Next step: propose_action invite_to_app for them, so they get the link by SMS.',
    inputSchema: { type: 'object', properties: {
      name: { type: 'string', description: 'First and last name' },
      phone: { type: 'string', description: 'Israeli mobile, e.g. 0501234567' },
      city: { type: 'string', description: 'Where they live (optional)' },
      role: { type: 'string', enum: ['worker'], description: 'Always "worker"' },
    }, required: ['name', 'phone'] },
    run: async (gw, a) => {
      const name = str(a.name);
      const phone = normalizePhone(str(a.phone));
      if (!name) return { refused: 'name_required' };
      const existing = (await listWorkers(gw)).find((w) => w.phone === phone);
      if (existing) return { refused: 'worker_exists', name: existing.name };
      const r = await createInvite(gw, { phone, name });
      if (!r.ok) return { refused: r.reason === 'already_worker' ? 'worker_exists' : r.reason, ...(r.reason === 'already_worker' ? { name } : {}) };
      const city = str(a.city);
      if (city) await updateWorkerCells(gw, phone, { city });
      // No approval card for this write, so the group always sees it.
      const admins = (await listWorkers(gw)).filter((w) => w.admin);
      await tellManagers(gw, admins, () => `🤖 Hermes добавил работника: ${iso(name)} (+${phone})${city ? `, ${iso(city)}` : ''}. Ещё не в приложении — нужно приглашение.`)
        .catch((e) => console.error('create_worker notice failed:', (e as Error).message));
      return { status: 'created', id: phone, next: 'propose invite_to_app so they get the link and set their ID and password' };
    },
  },
  {
    name: 'propose_action',
    description: [
      'Propose ONE change for one or many people (up to 30): FlowCat posts ONE card in the managers\' group with "✅ Да, всем N" / "❌ Нет". Nothing happens until a manager taps ✅; then the card shows the outcome and FlowCat posts the result. People for whom the action is impossible are skipped and returned in "skipped".',
      'Exactly what each kind does (do not promise anything else; SMS is used ONLY for invitations):',
      '- invite_to_app: for workers who do NOT use the app (readiness status "noapp"). FlowCat makes each a personal REUSABLE link https://flow-cat.vercel.app/join/<code> and SENDS IT TO THE WORKER BY SMS (text from the managers\' SMS template, in the worker\'s language). If an SMS cannot go (not set up, daily limit of 30, already sent within the hour, Twilio error) the link is posted in this group for a manager to forward. The link opens: set password (ID number) → profile → notifications → install app. Workers who already use the app are refused. '
        + 'channel (optional): "sms" (default) as above, or "whatsapp" = the link goes from Roma\'s personal WhatsApp with his text: "Привет, это Рома, чтобы нам было удобнее работать, я сделал приложение <link>, тебе нужно только зарегистрироваться." — only for people not known to lack WhatsApp (on_whatsapp no → skipped); needs Roma\'s sending switch on and counts toward 20 WhatsApp a day; if it cannot be queued the link is posted in the group to forward. Use whatsapp only when a manager asks for it.',
      '- remind_confirm: for app users who have not confirmed (status "app"); needs instance_id of their shift TOMORROW. Sends a push and/or Telegram message: "Завтра у вас смена: <place>, <time>. Подтвердите в FlowCat, что придёте." with a button to open the app. Workers with neither push nor Telegram are listed in the group so a manager can call them.',
      '- assign_shift: assigns the worker to the shift (instance_id). The worker is NOT notified. Refused if already on it or it overlaps another of their shifts. Check free_workers first.',
      '- reassign_shift: moves the worker to the shift (instance_id) in one step: removes them from any of their shifts that overlap it, then assigns. The card lists what they will be taken off. Not notified.',
      '- unassign_shift: removes the worker from ONE shift (instance_id) only — the recurring pattern and other dates are untouched. Use it to fix overlaps. Refused if they are not on that shift. The worker is NOT notified — say so to the managers so someone tells them.',
      '- create_template: creates a RECURRING shift pattern (like the admin "new shift" form). Give template = {place (exact FlowCat place name from get_worker/list_shifts), label (e.g. "משמרת בוקר"), schedule: [{days: [0..6, 0 = Sunday], start "HH:MM", end "HH:MM"}, ...], valid_from YYYY-MM-DD, valid_to optional, headcount optional}. Example Sun–Thu 07–15 and Fri 07–13: schedule [{days:[0,1,2,3,4],start:"07:00",end:"15:00"},{days:[5],start:"07:00",end:"13:00"}]. Optional targets = people to put on it permanently. On ✅ FlowCat creates it and generates the shifts for the coming weeks.',
      '- assign_template: puts people (targets) permanently on an existing pattern (template_id from list_templates); their future shifts are generated.',
      '- unassign_template: takes people (targets) off a recurring pattern (template_id from list_templates). On ✅ the pattern stops giving them shifts and their FUTURE shifts from it (from tomorrow) are removed, except ones they already confirmed — those are listed for a manager. Today\'s shift is kept. People not on the pattern are skipped. To move someone to another place: unassign_template from the old pattern, then assign_template to the new one (two cards).',
      '- message_worker: sends your exact text (message, max 500 chars, write it in the worker\'s language) to people (targets) as an app notification and a Telegram message (whichever they have; never SMS). The result says which channel reached each one; those with neither are listed with their phone for a manager to call. Also used to test notifications: e.g. a manager asks for a test push to themselves.',
      '- whatsapp_message: sends your exact text (message, max 1000 chars, in the worker\'s language, written as Roma would write — it comes from Roma\'s personal WhatsApp, under his name) to people (targets) who are on_whatsapp. Goes out within a minute of ✅, if Roma has sending on; max 20 a day; replies are NOT read (to see replies a manager adds the person on the FlowCat WhatsApp page). '
        + 'Picking a channel when asked to "write to" someone: check reachable_by — app/telegram → message_worker, whatsapp → whatsapp_message; both → ask the manager which unless they said; none → say so and give the phone to call.',
      '- set_language: sets the language (lang: ru|he|en) of people (targets). It decides the language of their SMS invitation and of FlowCat messages to them (app, Telegram reminders). The worker can still change it in the app. Workers with no language (lang "" in get_worker) get Russian. Propose it when someone clearly reads only Hebrew/English (e.g. writes in it, hebrew level is native).',
      '- change_sms_template: new wording for the SMS invitation (the only SMS FlowCat sends). Give sms_template = {lang: ru|he|en, text}; text MUST contain {link} and may contain {name}; max 500 chars. No targets. The card shows the current and new text with segments and price ($0.2575 per segment; Cyrillic/Hebrew = 70 chars per segment). Short texts are cheaper.',
      '- fix_attendance: corrects ONE check-in/check-out record (e.g. the worker forgot to check out). Give attendance = {id (attendance_id from list_attendance), check_in and/or check_out as Israel time "YYYY-MM-DD HH:MM" (a night shift\'s check-out is on the next date)}. No targets. Hours are recalculated from the two times. The card shows old → new times and hours; refused if check-out is before check-in, over 24 h or in the future. A time more than 1 h outside the planned shift is allowed but flagged: the result has "warning" — tell the manager. NEVER CHECKED IN (no record — e.g. the app failed, or the worker forgot): give attendance = {phone, instance_id (from list_shifts), check_in AND check_out} without id — the card creates the record (status corrected) and it counts in hours and payroll. Refused if the worker is not assigned to that shift (propose assign_shift first) or already has a record for it (then fix that record by its id).',
      '- add_place: a new place (object). Give place = {name (as the managers call it; no commas), address (FlowCat finds it on Google Maps and the card shows the found address and a map link) OR lat+lng, optional client, contact, geofence_radius_m (check-in zone, metres), grace_mins, notes}. No targets. If lat+lng are given the address is NOT looked up (use this when the lookup fails). Refused if the name exists (if it exists switched off, the error says so — propose edit_place active:true instead) or the address is not found / the lookup fails (the error explains why; then ask for lat/lng from Google Maps).',
      '- edit_place: change a place. place = {name (exact, from list_places), and only what changes: new_name (renames it EVERYWHERE — shifts, schedules, workers\' place lists, hours), address (looked up again) or lat+lng, client, contact, geofence_radius_m, grace_mins, notes, active (true = switch a switched-off place back on, false = switch off; schedules and shifts stay — to remove them use delete_place)}. Switched-off places are in list_places with active=false. The pay rate cannot be changed here — an admin does it in FlowCat. No targets. The card shows old → new.',
      '- cancel_shift: cancels ONE future shift. Give instance_id (top level, from list_shifts). No targets. The card lists who is on it; FlowCat does NOT tell them — the result lists name + phone for a manager to call. To take one person off a shift and keep the shift, use unassign_shift instead.',
      '- delete_template: switches off a recurring schedule (template_id from list_templates) and cancels its future shifts from tomorrow; today\'s shift stays. No targets. The card shows how many shifts go and who is on the schedule (they are not told — the result lists them).',
      '- edit_template: changes an existing recurring schedule IN PLACE (template_id from list_templates): label = new name and/or schedule = the FULL new week [{days:[0..6, 0 = Sunday], start, end}, ...] — e.g. to add Friday 07–13 to Sun–Thu 07–15 give [{days:[0,1,2,3,4],start:"07:00",end:"15:00"},{days:[5],start:"07:00",end:"13:00"}]. No targets. On ✅ future shifts are rebuilt: changed times updated, removed days cancelled, added days created for the people on the schedule. Place and pay stay. Never create a new schedule to change days — edit this one.',
      '- mark_absent: a worker is sick / on vacation / away and will not come. targets = the people (phone only), leave = {type: sick|vacation|unpaid|other, from YYYY-MM-DD, to YYYY-MM-DD (same date for one day)}. On ✅ FlowCat records approved leave and takes them off ALL their shifts in those dates (the card lists them), so no more missed-check-in alarms. The worker is not notified. Their places become free — then suggest a replacement (free_workers → assign_shift).',
      '- close_open_shifts: closes MANY forgotten check-outs with ONE card (use it whenever more than one record needs closing by the same rule; never many fix_attendance calls). Give close = {from YYYY-MM-DD, to YYYY-MM-DD (before today), hours (optional, 1..16)}. hours given → check-out = check-in + hours (e.g. a manager says «прибавь 8 часов»); no hours → check-out = the planned end of that day\'s shift (records with no planned shift are left open and counted on the card). Optional targets = only these people (phone only, up to 30); none = everyone with open records in the period. FlowCat computes every time itself; the card shows per person how many and which dates; on ✅ all are closed and hours recalculated. Records closed in the meantime are skipped. Always a card — do_action is refused for this kind. For one record with a specific time use fix_attendance.',
      '- delete_place: place = {name}. On ✅ the place is switched off, its recurring schedules are deleted and their future shifts cancelled (the card shows how many); one-off shifts and past hours stay. No targets. Destructive — propose only when a manager clearly asks.',
      'Prefer one card for a group of people over many cards. The evening readiness card already has buttons to invite everyone without the app and remind everyone with it — suggest pressing those when it fits.',
    ].join('\n'),
    inputSchema: {
      type: 'object',
      properties: {
        ...CARD_PROPS,
      },
      required: ['kind', 'reason'],
    },
    run: async (gw, a) => {
      const r = await proposeAction(gw, cardInput(a));
      if (!r.ok && str(a.kind) === 'message_worker') console.error('message_worker refused; arg keys:', Object.keys(a).join(','));
      if (!r.ok) throw new Error(`${r.error}${r.skipped?.length ? `; skipped: ${r.skipped.join('; ')}` : ''}`);
      return { posted: true, id: r.id, people: r.proposed, skipped: r.skipped, ...(r.warning ? { warning: `${r.warning} — the card shows this; tell the manager to check the time` } : {}), note: 'One card posted to the group; waiting for a manager to tap.' };
    },
  },
  {
    name: 'do_action',
    description: 'Decide a card YOURSELF instead of waiting for a manager\'s ✅. Same kinds, fields and checks as propose_action, plus decision. '
      + 'decision "approve": FlowCat runs it at once. ONLY when a manager in the chat EXPLICITLY said this may be done without confirmation (e.g. «можно без подтверждения», «делай без карточки») — put their exact words in permission. A plain request ("отмени смену") is NOT permission: use propose_action. Permission must come from the manager\'s message for THIS request — never reuse words given earlier for other people or dates. EXCEPTION fix_attendance (ONE record; for several records use propose_action close_open_shifts): a manager telling you the actual time (e.g. «он отработал до 20:00», «она ушла в 8 вечера») IS permission — call do_action approve at once with permission = that message quoted exactly (it must contain the time); no card. If the time is vague («вечером», «как обычно»), ask for it instead. '
      + 'decision "reject": you drop a card you were about to make (or were asked to make) because it does not move the managers\' goal forward, contradicts what they said, or looks like a mistake — write why in note; nothing changes. '
      + 'Either way the group gets the full card marked "одобрено Володей" / "отклонено Володей". Nothing is undone by a button — to reverse, propose the opposite action.',
    inputSchema: {
      type: 'object',
      properties: {
        ...CARD_PROPS,
        decision: { type: 'string', enum: ['approve', 'reject'] },
        permission: { type: 'string', description: 'approve: the manager\'s exact words allowing it without confirmation' },
        note: { type: 'string', description: 'reject: why (required); approve: optional comment' },
      },
      required: ['kind', 'reason', 'decision'],
    },
    run: async (gw, a) => {
      // A missing decision with the manager's permission quoted means approve — the weak model often drops the field.
      const decision = str(a.decision) === 'reject' ? 'reject' : str(a.decision) === 'approve' || (!str(a.decision) && str(a.permission)) ? 'approve' : '';
      if (!decision) throw new Error('Missing field "decision". YOU decide it now, do not ask the manager: call do_action again with decision "approve" (+ permission = the manager\'s exact words allowing it without confirmation) or "reject" (+ note = why). No such words from a manager → use propose_action instead.');
      const r = await proposeAction(gw, cardInput(a), { decision, permission: str(a.permission), note: str(a.note) });
      if (!r.ok) throw new Error(`${r.error}${r.skipped?.length ? `; skipped: ${r.skipped.join('; ')}` : ''}`);
      return { decision, result: r.result, skipped: r.skipped, ...(r.warning ? { warning: r.warning } : {}), note: 'The decided card was posted to the group.' };
    },
  },
];

function cardInput(a: Args): Parameters<typeof proposeAction>[1] {
  const targets = (Array.isArray(a.targets) ? a.targets : []).map((t: Record<string, unknown>) => ({ phone: str(t?.phone), instanceId: str(t?.instance_id) || undefined }));
  return {
    kind: str(a.kind), targets, reason: str(a.reason),
    template: a.template && typeof a.template === 'object' ? (a.template as TemplateSpec) : undefined,
    templateId: str(a.template_id) || undefined,
    lang: str(a.lang) || undefined,
    message: str(a.message) || str(a.text) || str(a.body) || undefined,
    smsTemplate: a.sms_template && typeof a.sms_template === 'object' ? { lang: str((a.sms_template as Args).lang), text: str((a.sms_template as Args).text) } : undefined,
    channel: str(a.channel) || undefined,
    instanceId: str(a.instance_id) || undefined,
    label: str(a.label) || undefined,
    schedule: Array.isArray(a.schedule) ? (a.schedule as TemplateSpec['schedule']) : undefined,
    place: a.place && typeof a.place === 'object' ? (a.place as unknown as PlaceSpec) : undefined,
    leave: a.leave && typeof a.leave === 'object' ? { type: str((a.leave as Args).type), from: str((a.leave as Args).from), to: str((a.leave as Args).to) } : undefined,
    close: a.close && typeof a.close === 'object' ? { from: str((a.close as Args).from), to: str((a.close as Args).to), hours: (a.close as Args).hours === undefined || (a.close as Args).hours === '' ? undefined : Number((a.close as Args).hours) } : undefined,
    attendance: a.attendance && typeof a.attendance === 'object' ? { id: str((a.attendance as Args).id) || undefined, phone: str((a.attendance as Args).phone) || undefined, instance_id: str((a.attendance as Args).instance_id) || undefined, check_in: str((a.attendance as Args).check_in) || undefined, check_out: str((a.attendance as Args).check_out) || undefined } : undefined,
  };
}

/** MCP JSON-RPC (stateless, JSON responses). Returns null for notifications (no reply). */
export async function handleMcp(gw: SheetsGateway, msg: { id?: unknown; method?: string; params?: Record<string, unknown> }, tz: string) {
  const reply = (result: unknown) => ({ jsonrpc: '2.0', id: msg.id ?? null, result });
  const fail = (code: number, message: string) => ({ jsonrpc: '2.0', id: msg.id ?? null, error: { code, message } });
  if (msg.id === undefined) return null;
  switch (msg.method) {
    case 'initialize':
      return reply({
        protocolVersion: typeof msg.params?.protocolVersion === 'string' ? msg.params.protocolVersion : '2025-03-26',
        capabilities: { tools: {} },
        serverInfo: { name: 'flowcat', version: '1.0.0' },
        instructions: 'FlowCat security-guard staffing data (Israel). Read freely; add new workers with create_worker; change anything else only via propose_action.',
      });
    case 'ping':
      return reply({});
    case 'tools/list':
      return reply({ tools: TOOLS.map(({ name, description, inputSchema }) => ({ name, description, inputSchema })) });
    case 'tools/call': {
      const tool = TOOLS.find((t) => t.name === msg.params?.name);
      if (!tool) return fail(-32602, `unknown tool ${String(msg.params?.name)}`);
      try {
        const out = await tool.run(gw, (msg.params?.arguments ?? {}) as Args, tz);
        return reply({ content: [{ type: 'text', text: JSON.stringify(out) }] });
      } catch (e) {
        // A refusal is an answer for Volodia to act on, not a broken server: Hermes pauses a server after 3 error replies,
        // so send it as plain text (not JSON with "error", not isError).
        return reply({ content: [{ type: 'text', text: `NOT DONE: ${(e as Error).message}` }] });
      }
    }
    default:
      return fail(-32601, `method not found: ${msg.method}`);
  }
}
