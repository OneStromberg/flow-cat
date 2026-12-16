import { unassignFromTemplate, listRecurring, setWorkerLang, queueWa, WA_DAILY_CAP, listAttendance, adminCorrect, closeOpenMany, createCorrected, hoursBetween, localWallClockToUTC, addPlace, updatePlace, renamePlace, cascadeDeletePlace, cancelInstance, deleteTemplate, updateTemplate, cancelFutureInstancesForTemplate, applyTemplateEdit, addLeave, setLeaveStatus, type Place } from '@scourage/worklog-core';
import { addDaysISO } from '../data/worker-checkin';
import { geocode } from '../geocode';
import { checkSmsTemplate, getSmsTemplates, setSmsTemplate, smsSegments, renderSms, SMS_PRICE_USD, type SmsLang } from '@scourage/worklog-core';
import { deliverInvites, type InvitePerson } from '../sms-invite';
import { randomBytes } from 'node:crypto';
import { queryRows, rowsToObjects, type SheetsGateway } from '@scourage/sheets-helper';
import {
  findWorker, listWorkers, listInstances, listAssignments, assignManual, removeAssignment, inviteToApp, instancesOverlap, normalizePhone, toE164,
  addTemplate, addRecurring, listTemplates, listPlaces, generateInstances, seedTemplateInstances, todayISO,
  type ShiftInstance, type Worker, type DayTime,
} from '@scourage/worklog-core';
import { COMPANY_TZ } from '../sheets';
import { tellManagers, iso } from '../tell-managers';
import { notifyPhone } from '../push';
import { appUrl } from '../telegram';
import { tf, resolveLang } from '../i18n/strings';
import { shiftLine } from '../call-day-off';

/**
 * Actions the Hermes agent proposes. Hermes never changes data itself: it proposes, FlowCat posts ONE card with
 * ✅/❌ to the managers' group (for one or many people), and a manager's tap runs it (api/telegram/webhook).
 */
export const AGENT_KINDS = ['invite_to_app', 'remind_confirm', 'assign_shift', 'reassign_shift', 'unassign_shift', 'create_template', 'assign_template', 'unassign_template', 'change_sms_template', 'set_language', 'message_worker', 'whatsapp_message', 'fix_attendance', 'add_place', 'edit_place', 'delete_place', 'cancel_shift', 'delete_template', 'edit_template', 'mark_absent', 'close_open_shifts'] as const;
export type AgentKind = (typeof AGENT_KINDS)[number];
export interface Target { phone: string; instanceId?: string }

const TAB = 'AgentActions';
const COLS = ['id', 'kind', 'phone', 'instance_id', 'reason', 'status', 'created_at', 'decided_by', 'decided_at', 'result', 'targets', 'payload'];
const MAX_TARGETS = 30;

const TITLE: Record<AgentKind, string> = {
  invite_to_app: '📨 Пригласить в приложение',
  remind_confirm: '🔔 Напомнить подтвердить смену',
  assign_shift: '➕ Назначить на смену',
  reassign_shift: '🔁 Перевести на смену',
  create_template: '🗓 Создать постоянный график',
  assign_template: '🗓 Поставить в постоянный график',
  unassign_template: '🗓 Снять с постоянного графика',
  unassign_shift: '➖ Снять со смены',
  set_language: '🌐 Сменить язык работника',
  message_worker: '✉️ Сообщение работнику',
  whatsapp_message: '💬 WhatsApp от Ромы',
  change_sms_template: '✏️ Изменить шаблон SMS-приглашения',
  fix_attendance: '🕒 Исправить приход/уход',
  add_place: '🏢 Новый объект',
  edit_place: '🏢 Изменить объект',
  delete_place: '🗑 Удалить объект',
  cancel_shift: '🚫 Отменить смену',
  delete_template: '🗑 Удалить постоянный график',
  edit_template: '✏️ Изменить постоянный график',
  mark_absent: '🤒 Отметить отсутствие',
  close_open_shifts: '🧹 Закрыть незакрытые смены',
};

/** A place change from the agent. lat/lng win over address; an address alone is looked up on Google. Pay rate is never touched. */
export interface PlaceSpec {
  name: string; new_name?: string; address?: string; lat?: string; lng?: string; client?: string; contact?: string;
  geofence_radius_m?: string; notes?: string; grace_mins?: string; place_id?: string;
  /** edit_place only: 'true' switches the place on, 'false' off (schedules untouched). */
  active?: string;
}
const PLACE_FIELDS: Array<[keyof PlaceSpec, keyof Place, string]> = [
  ['address', 'address', 'Адрес'], ['client', 'client', 'Клиент'], ['contact', 'contact', 'Контакт'],
  ['geofence_radius_m', 'geofenceRadiusM', 'Зона отметки, м'], ['grace_mins', 'graceMins', 'Опоздание без тревоги, мин'], ['notes', 'notes', 'Заметки'],
];
const mapLink = (lat: string, lng: string) => `https://maps.google.com/?q=${lat},${lng}`;
const num = (v: string | undefined) => v === undefined || v === '' || Number.isFinite(Number(v));

/** Validates a place change (again at ✅) and, for a new address, fixes its coordinates so the manager approves the exact spot. */
async function planPlace(gw: SheetsGateway, kind: 'add_place' | 'edit_place' | 'delete_place', raw: PlaceSpec | undefined, lookup = true): Promise<{ header: string; spec: PlaceSpec } | string> {
  if (!raw?.name?.trim()) return 'place: {name, ...} is required';
  const spec: PlaceSpec = Object.fromEntries(Object.entries(raw).filter(([, v]) => v !== undefined && v !== null).map(([k, v]) => [k, String(v).trim()])) as unknown as PlaceSpec;
  for (const k of ['lat', 'lng', 'geofence_radius_m', 'grace_mins'] as const) if (!num(spec[k])) return `${k} must be a number`;
  const places = await listPlaces(gw);
  const taken = (n: string, except = '') => places.some((p) => p.name.toLowerCase() === n.toLowerCase() && p.name !== except);
  if (spec.active !== undefined && spec.active !== 'true' && spec.active !== 'false') return 'active must be true or false';
  if (spec.active !== undefined && kind !== 'edit_place') return 'active — только для edit_place';
  // A switched-off place can only be edited (e.g. switched back on).
  const cur = places.find((p) => p.name === spec.name && (p.active || kind === 'edit_place'));
  if (kind !== 'add_place' && !cur) return `объект "${spec.name}" не найден (точное имя — из list_places)`;
  if (lookup && spec.address && !(spec.lat && spec.lng)) {
    const g = await geocode(spec.address);
    if (g === null) return `адрес "${spec.address}" не найден — уточните адрес или дайте lat/lng`;
    if (typeof g === 'string') return `${g} — дайте координаты lat/lng (из Google Maps)`;
    Object.assign(spec, { lat: g.lat, lng: g.lng, address: g.address, place_id: g.placeId });
  }
  if (kind === 'add_place') {
    const off = places.find((p) => !p.active && p.name.toLowerCase() === spec.name.toLowerCase());
    if (off) return `объект "${off.name}" уже есть, но выключен — включить его: edit_place {name: "${off.name}", active: true}`;
    if (taken(spec.name)) return `объект "${spec.name}" уже есть`;
    if (spec.name.includes(',')) return 'в названии нельзя запятую';
    if (!spec.lat || !spec.lng) return 'нужен address или lat/lng — по ним работает зона отметки';
    const lines = [`📍 ${iso(spec.name)}`, spec.address ? `Адрес: ${iso(spec.address)}` : '', `Карта: ${mapLink(spec.lat, spec.lng)}`,
      ...PLACE_FIELDS.filter(([k]) => k !== 'address' && spec[k]).map(([k, , l]) => `${l}: ${iso(spec[k]!)}`)];
    return { header: lines.filter(Boolean).join('\n'), spec };
  }
  if (kind === 'delete_place') {
    const today = todayISO(COMPANY_TZ);
    const tpls = (await listTemplates(gw)).filter((t) => t.active && t.location === cur!.name);
    const ids = new Set(tpls.map((t) => t.id));
    const future = (await listInstances(gw, { from: today, to: '9999-12-31' })).filter((i) => i.status !== 'cancelled' && ids.has(i.templateId));
    return { header: `📍 ${iso(cur!.name)}\nОбъект выключится; удалятся его постоянные графики: ${tpls.length}; отменятся будущие смены по ним: ${future.length}. Разовые смены и прошлые часы останутся.`, spec };
  }
  if (spec.new_name !== undefined) {
    if (!spec.new_name || spec.new_name === cur!.name) delete spec.new_name;
    else if (taken(spec.new_name, cur!.name)) return `объект "${spec.new_name}" уже есть`;
    else if (spec.new_name.includes(',')) return 'в названии нельзя запятую';
  }
  const lines = [`📍 ${iso(cur!.name)}`];
  if (spec.active !== undefined && (spec.active === 'true') === cur!.active) delete spec.active;
  if (spec.active === 'true') lines.push('Статус: выключен → включён (работники снова видят объект)');
  if (spec.active === 'false') lines.push('Статус: включён → выключен (графики и смены не трогаются; убрать их — delete_place)');
  if (spec.new_name) lines.push(`Название: ${iso(cur!.name)} → ${iso(spec.new_name)} (везде: смены, графики, списки работников, часы)`);
  for (const [k, f, l] of PLACE_FIELDS) if (spec[k] !== undefined && spec[k] !== cur![f]) lines.push(`${l}: ${iso(String(cur![f]) || '—')} → ${iso(spec[k]! || '—')}`);
  if ((spec.lat && spec.lat !== cur!.lat) || (spec.lng && spec.lng !== cur!.lng)) lines.push(`Точка: ${mapLink(spec.lat || cur!.lat, spec.lng || cur!.lng)}`);
  if (lines.length === 1) return 'нечего менять';
  return { header: lines.join('\n'), spec };
}

/** Runs an approved place card; returns the result line or an error. */
async function applyPlace(gw: SheetsGateway, kind: 'add_place' | 'edit_place' | 'delete_place', spec: PlaceSpec): Promise<{ ok: true; text: string } | { ok: false; error: string }> {
  const plan = await planPlace(gw, kind, spec, false);
  if (typeof plan === 'string') return { ok: false, error: plan };
  const cur = (await listPlaces(gw)).find((p) => p.name === spec.name);
  const v = (k: keyof PlaceSpec, f: keyof Place) => spec[k] ?? (cur ? String(cur[f]) : '');
  const input = {
    name: spec.name, lat: v('lat', 'lat'), lng: v('lng', 'lng'), placeId: v('place_id', 'placeId'), address: v('address', 'address'), client: v('client', 'client'),
    geofenceRadiusM: v('geofence_radius_m', 'geofenceRadiusM'), contact: v('contact', 'contact'), baseRate: cur?.baseRate ?? '',
    requiredAttributes: (cur?.requiredAttributes ?? []).join(','), notes: v('notes', 'notes'), graceMins: v('grace_mins', 'graceMins'),
  };
  if (kind === 'add_place') {
    const r = await addPlace(gw, input);
    return r.ok ? { ok: true, text: `🏢 Объект добавлен: ${spec.name}` } : { ok: false, error: Object.values(r.errors).join('; ') };
  }
  if (kind === 'delete_place') {
    const r = await cascadeDeletePlace(gw, spec.name, todayISO(COMPANY_TZ));
    return r.ok ? { ok: true, text: `🗑 Объект ${spec.name} удалён: графиков ${r.templatesDeleted}, отменено смен ${r.instancesCancelled}` } : { ok: false, error: r.error };
  }
  const u = await updatePlace(gw, spec.name, input, spec.active === undefined ? undefined : spec.active === 'true');
  if (!u.ok) return { ok: false, error: u.error };
  if (!spec.new_name) return { ok: true, text: `🏢 Объект ${spec.name} изменён` };
  const r = await renamePlace(gw, spec.name, spec.new_name);
  if (!r.ok) return { ok: false, error: `поля сохранены, но переименовать не удалось: ${r.error}` };
  const c = r.counts;
  return { ok: true, text: `🏢 ${spec.name} → ${spec.new_name}: графиков ${c.templates}, смен: ${c.shifts}, записей часов ${c.worklogs}, работников ${c.workers}` };
}

/**
 * do_action: Volodia decides a card himself (owner's decision, 2026-12-05). approve = only when a manager in the chat
 * explicitly allowed it without confirmation (their words are quoted on the card); reject = Volodia drops a card that
 * would not move the goal forward. Either way the group sees the full card with the decision.
 */
export type DirectDecision = { decision: 'approve' | 'reject'; permission: string; note: string };

type AdminSpec = { instanceId?: string; templateId?: string; label?: string; schedule?: TemplateSpec['schedule'] };
const ADMIN_KINDS = ['cancel_shift', 'delete_template', 'edit_template'] as const;
/** Cancel one shift / switch off a schedule / rename a schedule: checked at proposal and again at ✅; run() does it and returns the result line. */
async function planAdmin(gw: SheetsGateway, kind: (typeof ADMIN_KINDS)[number], p: AdminSpec): Promise<{ header: string; payload: AdminSpec; run: () => Promise<string> } | string> {
  const today = todayISO(COMPANY_TZ);
  const names = async (phones: string[]) => {
    const ws = new Map((await listWorkers(gw)).map((w) => [w.phone, w.name]));
    return phones.map((ph) => `${ws.get(ph) || ph} ${toE164(ph)}`);
  };
  if (kind === 'cancel_shift') {
    const inst = (await listInstances(gw, { from: today, to: '9999-12-31' })).find((i) => i.id === p.instanceId);
    if (!inst) return 'смена не найдена (instance_id из list_shifts; прошедшие смены не отменяются)';
    if (inst.status === 'cancelled') return 'смена уже отменена';
    const people = await names((await listAssignments(gw, { instanceId: inst.id })).map((x) => x.employeePhone));
    return {
      header: `📅 ${iso(shiftLine(inst))}\nНа смене: ${people.length ? iso(people.join(', ')) : 'никого'}${people.length ? '\nFlowCat им не пишет — сообщите сами.' : ''}`,
      payload: { instanceId: inst.id },
      run: async () => { await cancelInstance(gw, inst.id); return `🚫 Смена отменена: ${shiftLine(inst)}${people.length ? `. Сообщите: ${people.join(', ')}` : ''}`; },
    };
  }
  const tpl = (await listTemplates(gw)).find((t) => t.id === p.templateId && t.active);
  if (!tpl) return 'template_id не найден или график уже выключен (list_templates)';
  const what = `📍 ${iso(tpl.location)}${tpl.label ? ` · ${iso(tpl.label)}` : ''} — ${scheduleLine(tpl.dayTimes)}`;
  if (kind === 'edit_template') {
    const label = p.label === undefined ? tpl.label : p.label.trim();
    if (label.length > 60) return 'label: до 60 знаков';
    const dts = p.schedule ? templateDayTimes({ place: tpl.location, schedule: p.schedule, valid_from: tpl.validFrom }) : tpl.dayTimes;
    if (typeof dts === 'string') return `schedule: ${dts}`;
    const newSched = scheduleLine(dts), oldSched = scheduleLine(tpl.dayTimes);
    if (label === tpl.label && newSched === oldSched) return 'нечего менять: дай label (новое название) и/или schedule (ВСЕ дни и время графика, как в create_template)';
    const people = await names((await listRecurring(gw, tpl.id)).filter((x) => x.active).map((x) => x.employeePhone));
    const changes = [
      label !== tpl.label ? `Название: ${iso(tpl.label || '—')} → ${iso(label || '—')}` : '',
      newSched !== oldSched ? `Дни и время: ${oldSched}\n→ ${newSched}\nБудущие смены (с сегодня) пересоберутся: новые дни добавятся людям из графика, убранные — отменятся. Работников не уведомляем.` : '',
    ].filter(Boolean).join('\n');
    return {
      header: `📍 ${iso(tpl.location)}${tpl.label ? ` · ${iso(tpl.label)}` : ''}\n${changes}${newSched !== oldSched ? `\nВ графике: ${people.length ? iso(people.join(', ')) : 'никого'}` : ''}`,
      payload: { templateId: tpl.id, ...(p.label !== undefined ? { label } : {}), ...(p.schedule ? { schedule: p.schedule } : {}) },
      run: async () => {
        const r = await updateTemplate(gw, tpl.id, {
          location: tpl.location, label, days: [...new Set(dts.map((d) => d.day))], start: dts[0].start, end: dts[0].end, headcount: String(tpl.headcount),
          validFrom: tpl.validFrom, validTo: tpl.validTo, rate: tpl.rate, instructions: tpl.instructions, dayTimes: dts,
          selfieStart: tpl.selfieStart, selfieEnd: tpl.selfieEnd,
        });
        if (!r.ok) throw new Error(Object.values(r.errors).join('; '));
        let extra = '';
        if (newSched !== oldSched) {
          const e = await applyTemplateEdit(gw, tpl.id, today);
          await generateInstances(gw, today);
          extra = `; смен изменено: ${e.updated}, отменено: ${e.cancelled}, новые дни добавлены${people.length ? `. Сообщите: ${people.join(', ')}` : ''}`;
        }
        return `✏️ График ${tpl.location}${label ? ` · ${label}` : ''}: ${newSched}${extra}`;
      },
    };
  }
  // Today's shift stays (people may be on the way), like unassign_template.
  const from = addDaysISO(today, 1);
  const future = (await listInstances(gw, { from, to: '9999-12-31' })).filter((i) => i.templateId === tpl.id && i.status === 'scheduled');
  const people = await names((await listRecurring(gw, tpl.id)).filter((x) => x.active).map((x) => x.employeePhone));
  return {
    header: `${what}\nГрафик выключится; отменятся будущие смены по нему (с завтра): ${future.length}. Сегодняшняя остаётся.\nВ графике: ${people.length ? iso(people.join(', ')) : 'никого'}`,
    payload: { templateId: tpl.id },
    run: async () => {
      const d = await deleteTemplate(gw, tpl.id);
      if (!d.ok) throw new Error(d.error);
      const c = await cancelFutureInstancesForTemplate(gw, tpl.id, from);
      return `🗑 График ${tpl.location}${tpl.label ? ` · ${tpl.label}` : ''} выключен, отменено смен: ${c.cancelled}${people.length ? `. Сообщите: ${people.join(', ')}` : ''}`;
    },
  };
}

/** Roma's own wording for a WhatsApp invitation; {link} = the worker's personal join link. */
export const WA_INVITE_TEXT = 'Привет, это Рома, чтобы нам было удобнее работать, я сделал приложение {link}, тебе нужно только зарегистрироваться.';

/** Correction of one attendance record (id), or a new one for an assigned worker who never checked in (phone + instance_id + both times). Times are Israel wall clock "YYYY-MM-DD HH:MM". */
export interface AttendanceFix { id?: string; phone?: string; instance_id?: string; check_in?: string; check_out?: string }
/** UTC ISO → "YYYY-MM-DD HH:MM" in Israel ('' stays ''). */
const IL = 'Asia/Jerusalem';
export const localTime = (isoUtc: string) => (isoUtc ? new Date(isoUtc).toLocaleString('sv-SE', { timeZone: IL }).slice(0, 16) : '');
const LOCAL = /^(\d{4}-\d{2}-\d{2})[ T]([01]\d|2[0-3]):([0-5]\d)$/;

/** A corrected time more than an hour outside the planned shift — likely a typo, so the card says so (it is still allowed). */
/** Planned start/end of a shift as epoch ms (Israel time); a night shift ends the next day. */
export function shiftBounds(s: { date: string; start: string; end: string }): { start: number; end: number } {
  const start = Date.parse(localWallClockToUTC(s.date, s.start, IL));
  return { start, end: Date.parse(localWallClockToUTC(s.date, s.end, IL)) + (s.end <= s.start ? 86_400_000 : 0) };
}

function outsideShift(s: { date: string; start: string; end: string }, inAt: string, outAt: string): string {
  const { start, end } = shiftBounds(s);
  const plan = `${s.start}–${s.end}`, H = 3_600_000;
  const dur = (ms: number) => { const m = Math.round(ms / 60_000); return `${Math.floor(m / 60)} ч${m % 60 ? ` ${m % 60} мин` : ''}`; };
  const w: string[] = [];
  const i = inAt ? Date.parse(inAt) : NaN, o = outAt ? Date.parse(outAt) : NaN;
  if (i < start - H) w.push(`приход на ${dur(start - i)} раньше начала смены ${plan}`);
  if (i > end) w.push(`приход после конца смены ${plan}`);
  if (o > end + H) w.push(`уход на ${dur(o - end)} позже конца смены ${plan}`);
  if (o < start) w.push(`уход раньше начала смены ${plan}`);
  return w.join('; ');
}

/** Checks a fix against the current record (at proposal and again at ✅): the card text and the UTC values to write. */
async function planFix(gw: SheetsGateway, f: AttendanceFix | undefined): Promise<{ header: string; summary: string; warning: string; fields: { checkInAt?: string; checkOutAt?: string }; create?: { instanceId: string; phone: string; date: string } } | string> {
  if (!f?.id && !(f?.phone && f?.instance_id)) return 'attendance: {id, check_in?, check_out?} to correct a record (id from list_attendance), or {phone, instance_id, check_in, check_out} to enter a shift for a worker who never checked in';
  if (!f.check_in && !f.check_out) return 'attendance: give check_in and/or check_out as "YYYY-MM-DD HH:MM" (Israel time)';
  let rec: { id: string; instanceId: string; employeePhone: string; date: string; checkInAt: string; checkOutAt: string; hours: string } | undefined;
  if (f.id) {
    rec = (await listAttendance(gw, {})).find((r) => r.id === f.id);
    if (!rec) return `attendance record "${f.id}" not found. id must be an attendance_id from list_attendance. If the worker never checked in (list_attendance recorded = missing), there is no id: call fix_attendance again with attendance = {phone, instance_id, check_in, check_out} and NO id — that creates the record.`;
  } else {
    if (!f.check_in || !f.check_out) return 'new record: give both check_in and check_out';
    const phone = normalizePhone(f.phone!);
    const date = rowsToObjects(await queryRows(gw, 'ShiftInstances', { col: 'id', in: [f.instance_id!] }))[0]?.date?.trim() ?? '';
    const inst = date ? (await listInstances(gw, { from: date, to: date })).find((i) => i.id === f.instance_id) : undefined;
    if (!inst || inst.status === 'cancelled') return `смена ${f.instance_id} не найдена или отменена (instance_id из list_shifts)`;
    const own = (await listAttendance(gw, { employeePhone: phone })).find((r) => r.instanceId === inst.id);
    if (own) return `у работника уже есть запись на эту смену: ${own.id} — исправь её через attendance.id`;
    if (!(await listAssignments(gw, { instanceId: inst.id })).some((a) => a.employeePhone === phone)) return 'работник не назначен на эту смену — сначала предложи assign_shift';
    rec = { id: '', instanceId: inst.id, employeePhone: phone, date: inst.date, checkInAt: '', checkOutAt: '', hours: '' };
  }
  const toUtc = (v: string | undefined, what: string) => {
    if (!v) return '';
    const m = LOCAL.exec(v.trim());
    if (!m) throw new Error(`${what}: "YYYY-MM-DD HH:MM" (Israel time)`);
    return localWallClockToUTC(m[1], `${m[2]}:${m[3]}`, IL);
  };
  let inAt: string, outAt: string;
  try { inAt = toUtc(f.check_in, 'check_in'); outAt = toUtc(f.check_out, 'check_out'); } catch (e) { return (e as Error).message; }
  const newIn = inAt || rec.checkInAt, newOut = outAt || rec.checkOutAt;
  if ([inAt, outAt].some((t) => t && Date.parse(t) > Date.now())) return 'время в будущем';
  if (newIn && newOut) {
    const h = hoursBetween(newIn, newOut);
    if (h <= 0) return 'уход раньше прихода';
    if (h > 24) return 'больше 24 часов';
  }
  const worker = await findWorker(gw, rec.employeePhone);
  const name = worker?.name || rec.employeePhone;
  const shift = (await listInstances(gw, { from: rec.date, to: rec.date })).find((i) => i.id === rec.instanceId);
  const hm = (t: string) => localTime(t).slice(11) || '—';
  const line = (label: string, was: string, now: string) => `${label}: ${hm(was)} → ${hm(now)}${localTime(now).slice(0, 10) !== rec.date && now ? ` (${localTime(now).slice(0, 10)})` : ''}`;
  const warning = shift ? outsideShift(shift, inAt, outAt) : '';
  const header = [
    `👤 ${iso(name)} (${toE164(rec.employeePhone)}) · ${rec.date}${shift ? ` · ${iso(shiftLine(shift))}` : ''}`,
    ...(rec.id ? [] : ['🆕 Новая запись: работник не отмечался в приложении']),
    ...(warning ? [`⚠️ ${warning}`] : []),
    ...(inAt ? [line('Приход', rec.checkInAt, inAt)] : []),
    ...(outAt ? [line('Уход', rec.checkOutAt, outAt)] : []),
    `Часов: ${rec.hours || '—'} → ${newIn && newOut ? hoursBetween(newIn, newOut) : '—'}`,
  ].join('\n');
  const summary = `🕒 ${name}, ${rec.date}:${inAt ? ` приход ${hm(inAt)}` : ''}${outAt ? ` уход ${hm(outAt)}` : ''}, часов: ${newIn && newOut ? hoursBetween(newIn, newOut) : '—'}`;
  return { header, summary, warning, fields: { ...(inAt ? { checkInAt: inAt } : {}), ...(outAt ? { checkOutAt: outAt } : {}) }, ...(rec.id ? {} : { create: { instanceId: rec.instanceId, phone: rec.employeePhone, date: rec.date } }) };
}

/** close_open_shifts: every open record (check-in, no check-out) dated from..to; hours = check-out at check-in + N h, none = at the planned shift end. */
export interface CloseSpec { from: string; to: string; hours?: number }
const CLOSE_MAX = 400;

/** Computes the check-outs (at proposal and again at ✅, so records closed meanwhile drop out). */
async function planClose(gw: SheetsGateway, c: CloseSpec | undefined, phones: string[]): Promise<{ header: string; summary: string; fixes: Array<{ id: string; checkOutAt: string }> } | string> {
  const D = /^\d{4}-\d{2}-\d{2}$/;
  if (!c || !D.test(c.from ?? '') || !D.test(c.to ?? '') || c.from > c.to) return 'close: {from, to: "YYYY-MM-DD", hours?: number}';
  if (c.to >= todayISO(COMPANY_TZ)) return 'close.to must be before today — today\'s shifts may still be running';
  const byHours = c.hours !== undefined && c.hours !== null && String(c.hours) !== '';
  const hours = Number(c.hours);
  if (byHours && !(hours >= 1 && hours <= 16)) return 'close.hours: 1..16 hours after check-in (leave it out = the planned shift end)';
  const want = new Set(phones.map(normalizePhone).filter(Boolean));
  const open = (await listAttendance(gw, { from: c.from, to: c.to })).filter((r) => r.checkInAt && !r.checkOutAt && (!want.size || want.has(r.employeePhone)));
  const shifts = byHours ? new Map() : new Map((await listInstances(gw, { from: c.from, to: c.to })).map((i) => [i.id, i]));
  const fixes: Array<{ id: string; checkOutAt: string }> = [];
  const per = new Map<string, { n: number; first: string; last: string }>();
  let noShift = 0;
  for (const r of open) {
    let out = '';
    if (byHours) out = new Date(Date.parse(r.checkInAt) + hours * 3_600_000).toISOString();
    else {
      const s = shifts.get(r.instanceId);
      if (s) out = localWallClockToUTC(s.end <= s.start ? addDaysISO(s.date, 1) : s.date, s.end, IL);
    }
    if (!out || Date.parse(out) <= Date.parse(r.checkInAt) || hoursBetween(r.checkInAt, out) > 24 || Date.parse(out) > Date.now()) { noShift++; continue; }
    fixes.push({ id: r.id, checkOutAt: out });
    const p = per.get(r.employeePhone) ?? { n: 0, first: r.date, last: r.date };
    per.set(r.employeePhone, { n: p.n + 1, first: r.date < p.first ? r.date : p.first, last: r.date > p.last ? r.date : p.last });
  }
  const rule = byHours ? `уход = приход + ${hours} ч` : 'уход = плановый конец смены';
  const skippedLine = noShift ? `Не трогаем ${noShift}: ${byHours ? 'время ушло бы в будущее' : 'нет плановой смены — закройте их правилом «приход + N ч»'}.` : '';
  if (!fixes.length) return `нет незакрытых смен ${c.from} — ${c.to}${want.size ? ' у этих людей' : ''}${skippedLine ? `. ${skippedLine}` : ''}`;
  if (fixes.length > CLOSE_MAX) return `слишком много: ${fixes.length} смен (максимум ${CLOSE_MAX}) — разбейте период`;
  const names = new Map((await listWorkers(gw)).map((w) => [w.phone, w.name || w.phone]));
  const people = [...per].sort((a, b) => b[1].n - a[1].n).map(([ph, p]) => `• ${iso(names.get(ph) ?? ph)} — ${p.n} (${p.first}${p.last !== p.first ? ` … ${p.last}` : ''})`);
  const header = [
    `Период: ${c.from} — ${c.to}`, `Правило: ${rule}`, `Всего: ${fixes.length} смен у ${per.size} чел.`,
    ...people.slice(0, 40), ...(people.length > 40 ? [`…и ещё ${people.length - 40} чел.`] : []),
    ...(skippedLine ? [skippedLine] : []),
    'Часы пересчитаются, записи помечаются «исправлено».',
  ].join('\n');
  const summary = `🧹 Закрыто ${fixes.length} незакрытых смен (${c.from} — ${c.to}, ${rule}): ${[...per].map(([ph, p]) => `${names.get(ph) ?? ph} ${p.n}`).join(', ')}`;
  return { header, summary, fixes };
}

/** Recurring pattern from the agent: days are 0–6 with 0 = Sunday (Israeli week). */
export interface TemplateSpec { place: string; label?: string; schedule: Array<{ days: number[]; start: string; end: string }>; valid_from: string; valid_to?: string; headcount?: number }
const DAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const DAY_RU = ['Вс', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб'];
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

function templateDayTimes(t: TemplateSpec): DayTime[] | string {
  const out: Array<DayTime & { n: number }> = [];
  for (const part of t.schedule ?? []) {
    if (!TIME.test(part.start) || !TIME.test(part.end) || part.start === part.end) return `время ${part.start}–${part.end} неверно`;
    for (const n of part.days ?? []) {
      if (!Number.isInteger(n) || n < 0 || n > 6) return `день ${n} неверен (0–6, 0 = воскресенье)`;
      out.push({ n, day: DAY[n], start: part.start, end: part.end });
    }
  }
  if (!out.length) return 'нет дней';
  return out.sort((a, b) => a.n - b.n || a.start.localeCompare(b.start)).map(({ day, start, end }) => ({ day, start, end }));
}

const scheduleLine = (dts: DayTime[]) => dts.map((d) => `${DAY_RU[DAY.indexOf(d.day)]} ${d.start}–${d.end}`).join(', ');

/** mark_absent: a sick day / vacation from..to (YYYY-MM-DD). */
export interface LeaveSpec { type: string; from: string; to: string }
const LEAVE_RU: Record<string, string> = { sick: 'болеет', vacation: 'отпуск', unpaid: 'за свой счёт', other: 'отсутствует' };
const ddmm = (d: string) => `${d.slice(8, 10)}.${d.slice(5, 7)}`;
const leaveLine = (l: LeaveSpec) => `${LEAVE_RU[l.type]} ${ddmm(l.from)}${l.to !== l.from ? `–${ddmm(l.to)}` : ''}`;
function checkLeave(l: LeaveSpec | undefined): string | null {
  if (!l || !LEAVE_RU[l.type]) return 'leave = {type: sick|vacation|unpaid|other, from, to}';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(l.from) || !/^\d{4}-\d{2}-\d{2}$/.test(l.to) || l.from > l.to) return 'leave.from / leave.to: YYYY-MM-DD, from <= to';
  if (addDaysISO(l.from, 62) < l.to) return 'leave: at most 2 months at once';
  return null;
}

interface Checked { worker: Worker; shift?: ShiftInstance; off?: ShiftInstance[]; line: string }

/** Is the action still valid for this person right now? Run when proposing and again at tap time. */
async function check(gw: SheetsGateway, kind: AgentKind, t: Target, all: ShiftInstance[], onTpl?: Set<string>, leave?: LeaveSpec): Promise<Checked | string> {
  const worker = await findWorker(gw, t.phone);
  if (!worker) return `${t.phone}: работник не найден`;
  const who = `${iso(worker.name || worker.phone)} (${toE164(worker.phone)})`;
  if (kind === 'invite_to_app' || kind === 'create_template') return { worker, line: who };
  if (kind === 'message_worker') return { worker, line: who };
  if (kind === 'whatsapp_message') {
    if (worker.waMatched === 'no') return `${worker.name || worker.phone}: нет WhatsApp`;
    return { worker, line: worker.waMatched === 'yes' ? who : `${who} (WhatsApp ещё не проверен)` };
  }
  if (kind === 'set_language') return { worker, line: `${who} — сейчас: ${LANG_RU[worker.lang ?? ''] ?? 'не выбран'}` };
  if (kind === 'assign_template') return { worker, line: who };
  if (kind === 'unassign_template') return onTpl?.has(worker.phone) ? { worker, line: who } : `${worker.name || worker.phone}: не стоит в этом графике`;
  if (kind === 'mark_absent') {
    const ids = new Set((await listAssignments(gw, { employeePhone: worker.phone })).map((a) => a.instanceId));
    const off = all.filter((i) => ids.has(i.id) && i.status !== 'cancelled' && i.date >= leave!.from && i.date <= leave!.to).sort((x, y) => (x.date + x.start).localeCompare(y.date + y.start));
    return { worker, off, line: `${who} — ${off.length ? `снимем со смен: ${off.map((o) => iso(shiftLine(o))).join(', ')}` : 'смен в эти дни нет'}` };
  }

  const shift = all.find((i) => i.id === t.instanceId);
  if (!shift || shift.status === 'cancelled') return `${worker.name}: смена не найдена или отменена`;
  const mine = await listAssignments(gw, { employeePhone: worker.phone });
  const assigned = mine.some((a) => a.instanceId === shift.id);
  if (kind === 'unassign_shift') {
    if (!assigned) return `${worker.name}: не назначен(а) на эту смену`;
    return { worker, shift, line: `${who} ✕ ${iso(shiftLine(shift))}` };
  }
  if (kind === 'remind_confirm') {
    if (!assigned) return `${worker.name}: не назначен(а) на эту смену`;
    return { worker, shift, line: `${who} — ${iso(shiftLine(shift))}` };
  }
  if (assigned) return `${worker.name}: уже назначен(а) на эту смену`;
  const ids = new Set(mine.map((a) => a.instanceId));
  if (kind === 'reassign_shift') {
    const off = all.filter((i) => ids.has(i.id) && i.status !== 'cancelled' && instancesOverlap(i, shift));
    return { worker, shift, off, line: `${who} → ${iso(shiftLine(shift))}${off.length ? ` (снимем с: ${off.map((o) => iso(shiftLine(o))).join(', ')})` : ''}` };
  }
  const clash = all.find((i) => ids.has(i.id) && i.status !== 'cancelled' && instancesOverlap(i, shift));
  if (clash) return `${worker.name}: пересекается с другой сменой (${shiftLine(clash)})`;
  return { worker, shift, line: `${who} → ${iso(shiftLine(shift))}` };
}

async function rows(gw: SheetsGateway) {
  const raw = await gw.readTab(TAB);
  if (!raw.length || COLS.some((c) => !raw[0].includes(c))) await gw.writeHeaderRow(TAB, COLS);
  return rowsToObjects(raw.length ? [COLS, ...raw.slice(1)] : []);
}

const allInstances = (gw: SheetsGateway) => listInstances(gw, { from: '0000-01-01', to: '9999-12-31' });

function targetsOf(o: Record<string, string>): Target[] {
  try { if (o.targets) return JSON.parse(o.targets) as Target[]; } catch { /* old single-person row */ }
  return [{ phone: o.phone, instanceId: o.instance_id || undefined }];
}

export function agentButtons(id: string, n: number) {
  return { inline_keyboard: [[{ text: n > 1 ? `✅ Да, всем ${n}` : '✅ Да', callback_data: `agent_ok:${id}` }, { text: '❌ Нет', callback_data: `agent_no:${id}` }]] };
}

/** One card for all valid targets; invalid ones are returned so the agent can tell the managers why. */
export async function proposeAction(
  gw: SheetsGateway,
  input: { kind: string; targets: Target[]; reason: string; template?: TemplateSpec; templateId?: string; smsTemplate?: { lang: string; text: string }; lang?: string; message?: string; attendance?: AttendanceFix; place?: PlaceSpec; channel?: string; instanceId?: string; label?: string; leave?: LeaveSpec; schedule?: TemplateSpec['schedule']; close?: CloseSpec },
  /** Decided by Volodia instead of a manager's tap (do_action). */
  direct?: DirectDecision,
): Promise<{ ok: true; id: string; proposed: number; skipped: string[]; warning?: string; result?: string } | { ok: false; error: string; skipped?: string[] }> {
  let warning = '';
  if (direct?.decision === 'approve' && !direct.permission.trim()) return { ok: false, error: 'permission: quote the manager\'s exact words allowing this without confirmation; without them use propose_action' };
  if (direct?.decision === 'approve' && input.kind === 'fix_attendance') {
    // The manager's own words must name the time being written («до 20:00», «в 8», «20.00»): no card guards a typo otherwise.
    const times = [input.attendance?.check_in, input.attendance?.check_out].map((t) => /(\d\d):(\d\d)$/.exec(t ?? '')).filter((m): m is RegExpExecArray => !!m);
    const said = (m: RegExpExecArray) => { const h = Number(m[1]); const hs = [h, h > 12 ? h - 12 : h].map(String); return hs.some((x) => new RegExp(`(^|\\D)0?${x}([:.]${m[2]}|(?!\\d))`).test(direct.permission)) && (m[2] === '00' || direct.permission.includes(m[2])); };
    const miss = times.find((m) => !said(m));
    if (miss) return { ok: false, error: `permission: the manager's words do not contain ${miss[1]}:${miss[2]}; quote the message where they named this time, or use propose_action` };
  }
  if (direct?.decision === 'approve' && input.kind === 'close_open_shifts') return { ok: false, error: 'close_open_shifts is always a card for a manager\'s ✅ — use propose_action' };
  if (direct?.decision === 'reject' && !direct.note.trim()) return { ok: false, error: 'note: why you reject it' };
  if (!(AGENT_KINDS as readonly string[]).includes(input.kind)) return { ok: false, error: `kind must be one of ${AGENT_KINDS.join(', ')}` };
  const kind = input.kind as AgentKind;
  if (input.targets.length > MAX_TARGETS || (!input.targets.length && !NO_TARGETS.includes(kind))) return { ok: false, error: `targets: 1..${MAX_TARGETS} people` };
  if (['remind_confirm', 'assign_shift', 'reassign_shift', 'unassign_shift'].includes(kind) && input.targets.some((t) => !t.instanceId)) return { ok: false, error: 'instance_id is required for every target of this kind' };
  let header = '';
  let payload = '';
  if (kind === 'create_template') {
    const t = input.template;
    if (!t) return { ok: false, error: 'template is required' };
    if (!(await listPlaces(gw)).some((p) => p.name === t.place)) return { ok: false, error: `объект "${t.place}" не найден в FlowCat` };
    if (!/^\d{4}-\d{2}-\d{2}$/.test(t.valid_from ?? '') || (t.valid_to && !/^\d{4}-\d{2}-\d{2}$/.test(t.valid_to))) return { ok: false, error: 'valid_from / valid_to: YYYY-MM-DD' };
    const dts = templateDayTimes(t);
    if (typeof dts === 'string') return { ok: false, error: dts };
    header = `📍 ${iso(t.place)}${t.label ? ` · ${iso(t.label)}` : ''}\n${scheduleLine(dts)}\nс ${t.valid_from}${t.valid_to ? ` по ${t.valid_to}` : ''}${t.headcount && t.headcount > 1 ? ` · ${t.headcount} чел.` : ''}`;
    payload = JSON.stringify({ template: t });
  }
  let onTpl: Set<string> | undefined;
  if (kind === 'assign_template' || kind === 'unassign_template') {
    const tpl = (await listTemplates(gw)).find((x) => x.id === input.templateId && x.active);
    if (!tpl) return { ok: false, error: 'template_id не найден или неактивен' };
    header = `📍 ${iso(tpl.location)}${tpl.label ? ` · ${iso(tpl.label)}` : ''} — ${scheduleLine(tpl.dayTimes)}`;
    payload = JSON.stringify({ templateId: tpl.id });
    if (kind === 'unassign_template') onTpl = await activeOn(gw, tpl.id);
  }
  if (kind === 'message_worker') {
    const m = (input.message ?? '').trim();
    if (!m || m.length > 500) return { ok: false, error: 'message_worker needs the field "message" (top level, next to kind): the exact text, 1..500 chars' };
    header = `Текст: «${m}»`;
    payload = JSON.stringify({ message: m });
  }
  if (kind === 'whatsapp_message') {
    const m = (input.message ?? '').trim();
    if (!m || m.length > 1000) return { ok: false, error: 'whatsapp_message needs the field "message" (top level, next to kind): the exact text, 1..1000 chars' };
    header = `Текст: «${m}»\nУйдёт с личного WhatsApp Ромы, от его имени.`;
    payload = JSON.stringify({ message: m });
  }
  if (kind === 'set_language') {
    if (!input.lang || !LANG_RU[input.lang]) return { ok: false, error: 'lang: ru, he или en' };
    header = `Новый язык: ${LANG_RU[input.lang]}`;
    payload = JSON.stringify({ lang: input.lang });
  }
  if (kind === 'change_sms_template') {
    const st = input.smsTemplate;
    if (!st || !['ru', 'he', 'en'].includes(st.lang)) return { ok: false, error: 'sms_template: {lang: ru|he|en, text}' };
    const problem = checkSmsTemplate(st.text);
    if (problem) return { ok: false, error: problem };
    header = smsCardHeader(st.lang, (await getSmsTemplates(gw))[st.lang as SmsLang].text, st.text.trim());
    payload = JSON.stringify({ smsTemplate: { lang: st.lang, text: st.text.trim() } });
    input = { ...input, targets: [] };
  }
  const viaWa = kind === 'invite_to_app' && input.channel === 'whatsapp';
  if (kind === 'invite_to_app' && input.channel && !['sms', 'whatsapp'].includes(input.channel)) return { ok: false, error: 'channel: sms (default) или whatsapp' };
  if (viaWa) {
    header = `Канал: WhatsApp Ромы (от его имени)\nТекст: «${WA_INVITE_TEXT.replace('{link}', '<личная ссылка>')}»`;
    payload = JSON.stringify({ channel: 'whatsapp' });
  }
  if (kind === 'add_place' || kind === 'edit_place' || kind === 'delete_place') {
    const plan = await planPlace(gw, kind, input.place);
    if (typeof plan === 'string') return { ok: false, error: plan };
    header = plan.header;
    payload = JSON.stringify({ place: plan.spec });
    input = { ...input, targets: [] };
  }
  if ((ADMIN_KINDS as readonly string[]).includes(kind)) {
    const plan = await planAdmin(gw, kind as (typeof ADMIN_KINDS)[number], { instanceId: input.instanceId, templateId: input.templateId, label: input.label, schedule: input.schedule });
    if (typeof plan === 'string') return { ok: false, error: plan };
    header = plan.header;
    payload = JSON.stringify(plan.payload);
    input = { ...input, targets: [] };
  }
  if (kind === 'mark_absent') {
    const bad = checkLeave(input.leave);
    if (bad) return { ok: false, error: bad };
    header = `Отсутствие: ${leaveLine(input.leave!)}. Работника не уведомляем; свободные места — найдите замену (free_workers).`;
    payload = JSON.stringify({ leave: input.leave });
  }
  if (kind === 'fix_attendance') {
    // The model often sends id "" and puts phone/instance_id in targets: read that as the "new record" form.
    const t0 = input.targets[0];
    const { id, ...rest } = input.attendance ?? {};
    input = { ...input, attendance: { ...rest, ...(id?.trim() ? { id: id.trim() } : {}), phone: rest.phone || t0?.phone || undefined, instance_id: rest.instance_id || t0?.instanceId || undefined } };
    const plan = await planFix(gw, input.attendance);
    if (typeof plan === 'string') return { ok: false, error: plan };
    header = plan.header;
    warning = plan.warning;
    payload = JSON.stringify({ attendance: input.attendance });
    input = { ...input, targets: [] };
  }
  if (kind === 'close_open_shifts') {
    const phones = input.targets.map((t) => t.phone);
    const plan = await planClose(gw, input.close, phones);
    if (typeof plan === 'string') return { ok: false, error: plan };
    header = plan.header;
    payload = JSON.stringify({ close: input.close, phones });
    input = { ...input, targets: [] };
  }
  const all = await allInstances(gw);
  const ok: Array<{ t: Target; c: Checked }> = [];
  const skipped: string[] = [];
  const seen = new Set<string>();
  for (const raw of input.targets) {
    const t = { phone: normalizePhone(raw.phone), instanceId: raw.instanceId };
    const key = `${t.phone}|${t.instanceId ?? ''}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const c = await check(gw, kind, t, all, onTpl, input.leave);
    if (typeof c === 'string') skipped.push(c);
    else if (viaWa && c.worker.waMatched === 'no') skipped.push(`${c.worker.name || c.worker.phone}: нет WhatsApp`);
    else ok.push({ t: { phone: c.worker.phone, instanceId: t.instanceId }, c });
  }
  if (!ok.length && !NO_TARGETS.includes(kind)) return { ok: false, error: 'nobody left to propose', skipped };
  await rows(gw);
  const id = randomBytes(6).toString('hex');
  const reason = input.reason.trim().slice(0, 500);
  const targets = ok.map((x) => x.t);
  await gw.appendRow(TAB, COLS.map((k) => ({
    id, kind, phone: targets[0]?.phone ?? '', instance_id: targets[0]?.instanceId ?? '', reason, status: 'pending',
    created_at: new Date().toISOString(), targets: JSON.stringify(targets), payload,
  } as Record<string, string>)[k] ?? ''));
  if (direct) {
    const approve = direct.decision === 'approve';
    const permission = direct.permission.trim().slice(0, 200);
    const note = direct.note.trim().slice(0, 300);
    const by = approve ? `Володя без подтверждения (разрешил: «${permission}»)` : `Володя отклонил: ${note}`;
    const d = await decideAction(gw, id, approve, by, appUrl(''), true);
    const saved = (await rows(gw)).find((r) => r.id === id);
    const done = saved?.status === 'done';
    const outcome = !approve ? `❌ Отклонено Володей: ${note}\nНичего не изменено.`
      : done ? `✅ Одобрено Володей без подтверждения\nРазрешение: «${permission}»${note ? `\n${note}` : ''}\n\nВыполнено:\n${saved!.result}`
      : `⚠️ Одобрено Володей, но не выполнено: ${saved?.result || d.cardNote || d.popup}`;
    await tellManagers(gw, (await listWorkers(gw)).filter((w) => w.admin), () => `🤖 Карточка Володи:\n${cardText(kind, ok.map((x) => x.c.line), header, reason)}\n\n${outcome}`);
    if (!approve) return { ok: true, id, proposed: 0, skipped, result: 'rejected — nothing changed; the group sees the rejected card' };
    return done ? { ok: true, id, proposed: ok.length, skipped, result: saved.result } : { ok: false, error: saved?.result || d.cardNote || d.popup, skipped };
  }
  const admins = (await listWorkers(gw)).filter((w) => w.admin);
  await tellManagers(gw, admins, () => `🤖 Hermes предлагает:\n${cardText(kind, ok.map((x) => x.c.line), header, reason)}`, { replyMarkup: agentButtons(id, Math.max(ok.length, 1)) });
  return { ok: true, id, proposed: ok.length, skipped, ...(warning ? { warning } : {}) };
}

/** The card body (title, people/details, why) — the same for a ✅ card and for one Volodia decided himself. */
function cardText(kind: AgentKind, lines: string[], header: string, reason: string): string {
  const list = [header, lines.map((l) => `• ${l}`).join('\n')].filter(Boolean).join('\n');
  return `${TITLE[kind]}${lines.length > 1 ? ` (${lines.length})` : ''}:\n${list}${reason ? `\n\nПочему: ${reason}` : ''}`;
}

/** A manager tapped ✅/❌ on a proposal card. Returns the short pop-up text and the line to put on the card. */
export async function decideAction(gw: SheetsGateway, id: string, approve: boolean, by: string, origin: string, quiet = false): Promise<{ popup: string; cardNote: string }> {
  const all = await rows(gw);
  const i = all.findIndex((o) => o.id === id);
  if (i < 0) return { popup: 'Предложение не найдено', cardNote: '' };
  const a = all[i];
  if (a.status !== 'pending') return { popup: `Уже решено: ${a.status === 'done' ? 'выполнено' : 'отклонено'}`, cardNote: '' };
  if (!(await gw.tryClaim(`agent|${id}`, 10 * 60_000))) return { popup: 'Уже выполняется', cardNote: '' };

  // A WhatsApp text lives on only in the outbox until sent — not in the card row.
  const kept = a.kind === 'whatsapp_message' ? { payload: '' } : {};
  const save = (status: string, result: string) =>
    gw.updateRow(TAB, i + 2, COLS.map((k) => ({ ...a, ...kept, status, decided_by: by, decided_at: new Date().toISOString(), result } as Record<string, string>)[k] ?? ''));
  const admins = (await listWorkers(gw)).filter((w) => w.admin);
  // quiet: do_action posts its own decided card with the result instead.
  const say = (text: string) => (quiet ? Promise.resolve() : tellManagers(gw, admins, () => text));

  if (!approve) {
    await save('rejected', '');
    return { popup: '❌ Отклонено', cardNote: `❌ Отклонено (${by})` };
  }
  const kind = a.kind as AgentKind;
  const pl = (() => { try { return JSON.parse(a.payload || '{}') as { template?: TemplateSpec; templateId?: string; smsTemplate?: { lang: string; text: string }; lang?: string; message?: string; attendance?: AttendanceFix; place?: PlaceSpec; channel?: string; instanceId?: string; label?: string; leave?: LeaveSpec; close?: CloseSpec; phones?: string[] }; } catch { return {}; } })();
  if (kind === 'change_sms_template') {
    const st = pl.smsTemplate;
    const r = st ? await setSmsTemplate(gw, st.lang, st.text, `hermes/${by}`) : { ok: false as const, error: 'нет текста' };
    if (!r.ok) {
      await save('rejected', r.error);
      return { popup: `Нельзя выполнить: ${r.error}`.slice(0, 190), cardNote: `⚠️ Не выполнено: ${r.error}` };
    }
    const result = `✏️ Шаблон SMS (${st!.lang}) обновлён`;
    await say(`${result}\n(решение: ${by})`);
    await save('done', result);
    return { popup: result, cardNote: `✅ Выполнено (${by}): ${result}` };
  }
  if (kind === 'add_place' || kind === 'edit_place' || kind === 'delete_place') {
    const r = pl.place ? await applyPlace(gw, kind, pl.place) : { ok: false as const, error: 'нет данных объекта' };
    if (!r.ok) {
      await save('rejected', r.error);
      return { popup: `Нельзя выполнить: ${r.error}`.slice(0, 190), cardNote: `⚠️ Не выполнено: ${r.error}` };
    }
    await say(`${r.text}\n(решение: ${by})`);
    await save('done', r.text);
    return { popup: r.text.slice(0, 190), cardNote: `✅ Выполнено (${by}): ${r.text}` };
  }
  if ((ADMIN_KINDS as readonly string[]).includes(kind)) {
    const plan = await planAdmin(gw, kind as (typeof ADMIN_KINDS)[number], pl);
    const r = typeof plan === 'string' ? { ok: false as const, error: plan } : await plan.run().then((text) => ({ ok: true as const, text }), (e: Error) => ({ ok: false as const, error: e.message }));
    if (!r.ok) {
      await save('rejected', r.error);
      return { popup: `Нельзя выполнить: ${r.error}`.slice(0, 190), cardNote: `⚠️ Не выполнено: ${r.error}` };
    }
    await say(`${r.text}\n(решение: ${by})`);
    await save('done', r.text);
    return { popup: r.text.slice(0, 190), cardNote: `✅ Выполнено (${by}): ${r.text}` };
  }
  if (kind === 'fix_attendance') {
    const plan = await planFix(gw, pl.attendance);
    const r = typeof plan === 'string' ? { ok: false as const, error: plan }
      : plan.create ? await createCorrected(gw, { instanceId: plan.create.instanceId, employeePhone: plan.create.phone, date: plan.create.date, checkInAt: plan.fields.checkInAt!, checkOutAt: plan.fields.checkOutAt! })
      : await adminCorrect(gw, pl.attendance!.id!, plan.fields);
    if (!r.ok || typeof plan === 'string') {
      const why = r.ok ? '' : r.error;
      await save('rejected', why);
      return { popup: `Нельзя выполнить: ${why}`.slice(0, 190), cardNote: `⚠️ Не выполнено: ${why}` };
    }
    await say(`${plan.summary}\n(решение: ${by})`);
    await save('done', plan.summary);
    return { popup: plan.summary.slice(0, 190), cardNote: `✅ Выполнено (${by}): ${plan.summary}` };
  }
  if (kind === 'close_open_shifts') {
    const plan = await planClose(gw, pl.close, pl.phones ?? []);
    if (typeof plan === 'string') {
      await save('rejected', plan);
      return { popup: `Нельзя выполнить: ${plan}`.slice(0, 190), cardNote: `⚠️ Не выполнено: ${plan}` };
    }
    const r = await closeOpenMany(gw, plan.fixes);
    const text = r.skipped.length ? `${plan.summary}\n(не закрыто ${r.skipped.length}: их уже закрыли)` : plan.summary;
    await say(`${text}\n(решение: ${by})`);
    await save('done', text);
    return { popup: text.slice(0, 190), cardNote: `✅ Выполнено (${by}): ${text}` };
  }
  const today = todayISO(COMPANY_TZ);
  let templateId = pl.templateId ?? '';
  const done0: string[] = [];
  if (kind === 'create_template' && pl.template) {
    const t = pl.template;
    const dts = templateDayTimes(t);
    const r = typeof dts === 'string' ? null : await addTemplate(gw, {
      location: t.place, label: t.label ?? '', days: dts.map((d) => d.day), start: dts[0].start, end: dts[0].end,
      headcount: String(t.headcount ?? 1), validFrom: t.valid_from, validTo: t.valid_to ?? '', rate: '', instructions: '', dayTimes: dts,
    });
    if (!r || !r.ok) {
      const why = typeof dts === 'string' ? dts : Object.values(r?.ok === false ? r.errors : {}).join('; ');
      await save('rejected', why);
      return { popup: `Нельзя выполнить: ${why}`.slice(0, 190), cardNote: `⚠️ Не выполнено: ${why}` };
    }
    templateId = r.id;
    done0.push(`🗓 График создан: ${t.place} — ${typeof dts === 'string' ? '' : scheduleLine(dts)}`);
  }
  const inst = await allInstances(gw);
  const onTpl = kind === 'unassign_template' ? await activeOn(gw, templateId) : undefined;
  const links: InvitePerson[] = [];
  const done: string[] = [];
  const failed: string[] = [];
  for (const t of targetsOf(a)) {
    const c = await check(gw, kind, t, inst, onTpl, pl.leave);
    if (typeof c === 'string') { failed.push(c); continue; }
    const name = c.worker.name || c.worker.phone;
    if (kind === 'invite_to_app') {
      const inv = await inviteToApp(gw, c.worker.phone);
      if (!inv.ok) failed.push(`${name}: ${inv.reason === 'uses_app' ? 'уже пользуется приложением' : 'не найден(а)'}`);
      else links.push({ phone: c.worker.phone, name, lang: c.worker.lang, link: appUrl(`/join/${inv.code}`) || `${origin}/join/${inv.code}` });
    } else if (kind === 'remind_confirm') {
      const s = c.shift!;
      const via = await notifyPhone(gw, c.worker, tf('alert.confirmTomorrow', resolveLang(c.worker.lang), { location: s.location, time: `${s.start}–${s.end}` }), { url: '/app/checkin?from=tomorrow', urgent: true, confirm: s.id });
      if (via === 'none') failed.push(`${name}: нет уведомлений — позвоните ${toE164(c.worker.phone)}`);
      else done.push(name);
    } else if (kind === 'create_template' || kind === 'assign_template') {
      if (!templateId) { failed.push(`${name}: график не найден`); continue; }
      await addRecurring(gw, templateId, c.worker.phone);
      done.push(`${name} → постоянный график`);
    } else if (kind === 'message_worker') {
      const via = pl.message ? await notifyPhone(gw, c.worker, pl.message, { url: '/app' }) : 'none';
      if (via === 'none') failed.push(`${name}: не дошло (нет уведомлений и Telegram) — позвоните ${toE164(c.worker.phone)}`);
      else done.push(`✉️ ${name}: доставлено (${via === 'push' ? 'уведомление' : via === 'telegram' ? 'Telegram' : 'уведомление + Telegram'})`);
    } else if (kind === 'whatsapp_message') {
      const q = pl.message ? await queueWa(gw, { phone: c.worker.phone, text: pl.message, cardId: id }) : { ok: false as const, reason: 'off' as const };
      if (q.ok) done.push(`💬 ${name}: в очереди WhatsApp (уйдёт в течение минуты)`);
      else failed.push(`${name}: ${q.reason === 'cap' ? `лимит ${WA_DAILY_CAP} WhatsApp в день` : 'отправка WhatsApp выключена (FlowCat → WhatsApp)'}`);
    } else if (kind === 'set_language') {
      if (!pl.lang || !LANG_RU[pl.lang]) { failed.push(`${name}: язык не указан`); continue; }
      await setWorkerLang(gw, c.worker.phone, pl.lang);
      done.push(`${name}: язык — ${LANG_RU[pl.lang]}`);
    } else if (kind === 'unassign_template') {
      const u = await unassignFromTemplate(gw, templateId, c.worker.phone, today);
      done.push(`${name} снят(а) с постоянного графика; убрано будущих смен: ${u.removed}${u.keptConfirmed.length ? ` (подтверждённые оставлены: ${u.keptConfirmed.join(', ')} — снимите вручную, если нужно)` : ''}`);
    } else if (kind === 'mark_absent') {
      const l = pl.leave!;
      const lv = await addLeave(gw, { employeePhone: c.worker.phone, type: l.type, from: l.from, to: l.to, reason: a.reason || '', createdBy: `hermes/${by}`.slice(0, 200) });
      if (!lv.ok) { failed.push(`${name}: ${Object.values(lv.errors).join('; ')}`); continue; }
      await setLeaveStatus(gw, lv.id, 'approved');
      for (const o of c.off ?? []) await removeAssignment(gw, o.id, c.worker.phone);
      done.push(`🤒 ${name}: ${leaveLine(l)} — записано${c.off?.length ? `; снят(а) со смен: ${c.off.map(shiftLine).join(', ')} — нужна замена` : ''} (работник не уведомлён)`);
    } else if (kind === 'unassign_shift') {
      await removeAssignment(gw, c.shift!.id, c.worker.phone);
      done.push(`${name} снят(а) со смены ${shiftLine(c.shift!)} (работник не уведомлён)`);
    } else if (kind === 'reassign_shift') {
      for (const o of c.off ?? []) await removeAssignment(gw, o.id, c.worker.phone);
      await assignManual(gw, c.shift!.id, c.worker.phone, `hermes/${by}`);
      done.push(`${name} → ${shiftLine(c.shift!)}${c.off?.length ? ` (снят(а) с: ${c.off.map(shiftLine).join(', ')})` : ''}`);
    } else {
      await assignManual(gw, c.shift!.id, c.worker.phone, `hermes/${by}`);
      done.push(`${name} → ${shiftLine(c.shift!)}`);
    }
  }
  if (templateId && (kind === 'create_template' || kind === 'assign_template')) {
    try {
      if (kind === 'create_template') await generateInstances(gw, today);
      else await seedTemplateInstances(gw, templateId, today);
    } catch (e) { console.error('agent: generating shifts after template change failed:', e); }
  }
  done.unshift(...done0);
  const parts: string[] = [];
  if (links.length && pl.channel === 'whatsapp') {
    for (const l of links) {
      const q = await queueWa(gw, { phone: l.phone, text: WA_INVITE_TEXT.replace('{link}', l.link), cardId: id });
      if (q.ok) done.push(`💬 ${l.name}: приглашение в очереди WhatsApp (уйдёт в течение минуты)`);
      else failed.push(`${l.name}: ${q.reason === 'cap' ? `лимит ${WA_DAILY_CAP} WhatsApp в день` : 'отправка WhatsApp выключена (FlowCat → WhatsApp)'} — перешлите ссылку сами: ${l.link}`);
    }
  } else if (links.length) parts.push(await deliverInvites(gw, links));
  if (done.length) parts.push(kind === 'remind_confirm' ? `🔔 Напомнили: ${done.join(', ')}` : done.join('\n'));
  if (failed.length) parts.push(`⚠️ Не выполнено (${failed.length}):\n${failed.map((f) => `• ${f}`).join('\n')}`);
  const result = parts.join('\n\n') || 'Нечего выполнять';
  await say(`${result}\n(решение: ${by})`);
  const okCount = (pl.channel === 'whatsapp' ? 0 : links.length) + done.length;
  await save(okCount ? 'done' : 'rejected', result.slice(0, 2000));
  const note = `✅ Выполнено (${by}): ${okCount}${failed.length ? `, не удалось: ${failed.length}` : ''}`;
  return { popup: note, cardNote: note };
}

const NO_TARGETS: AgentKind[] = ['create_template', 'change_sms_template', 'fix_attendance', 'add_place', 'edit_place', 'delete_place', 'cancel_shift', 'delete_template', 'edit_template', 'close_open_shifts'];

/** Card body for a template change: what workers get now vs. after ✅, and what one SMS will cost. */
export function smsCardHeader(lang: string, current: string, next: string): string {
  const seg = smsSegments(renderSms(next, { name: 'Александр', link: 'https://flow-cat.vercel.app/join/XXXXXXXX' }));
  return `Язык: ${lang}\nБыло: «${current}»\nСтанет: «${next}»\n≈ ${seg} сегм. · $${(seg * SMS_PRICE_USD).toFixed(2)} за SMS`;
}

const activeOn = async (gw: SheetsGateway, templateId: string) =>
  new Set((await listRecurring(gw, templateId)).filter((x) => x.active).map((x) => x.employeePhone));

const LANG_RU: Record<string, string> = { ru: 'русский', he: 'иврит', en: 'английский' };
