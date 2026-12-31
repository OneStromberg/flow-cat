import type { SheetsGateway } from '@scourage/sheets-helper';
import {
  computePay, listAdjustments, normalizePhone, parseShiftPremium, premiumCheck, serializeShiftPremium, setHoursApprovedUntil, todayISO, updateInstance, yearsWithoutHolidays, type HoursContext,
} from '@scourage/worklog-core';
import { countLines, loadCountData, rateOf, total, uncoveredShifts, type CountData } from './count';
import { COUNT_DEFAULT, type CountOptions } from './count-options';
import { recordRows, type RecordRow } from './records';
import { addDays } from './schedule';

export interface PayMoney { gross: number; bonus: number; penalty: number; net: number }
export interface PayPerson {
  phone: string; name: string; hours: number; /** Inside Shabbat or a holiday. */ premium: number; /** Planned length of the shifts that count. */ plan: number; /** Typed in by hand. */ typed: number;
  /** null for managers: money is for admins only. */
  money: PayMoney | null;
  approvedUntil: string; state: 'fix' | 'ready' | 'approved';
}
export interface PayData {
  month: string; from: string;
  /** Last day that counts: the end of the month, or yesterday while the month still runs. '' = nothing to approve yet. */
  until: string;
  count: CountOptions; people: PayPerson[]; fix: RecordRow[];
  /** Typed hours that overlap another record: already counted once, worth a look. */
  clashes: RecordRow[];
  uncovered: number; noHolidays: string[];
  premium: Array<{ site: string; hours: number; visits: number }>;
}

export const isMonth = (s: string): boolean => /^\d{4}-(0[1-9]|1[0-2])$/.test(s);
export function monthRange(month: string, today: string): { from: string; until: string } {
  const from = `${month}-01`;
  const last = addDays(addDays(from, 31).slice(0, 8) + '01', -1);
  const until = last < today ? last : addDays(today, -1);
  return { from, until: until < from ? '' : until };
}

/** The check for sites that forgot Shabbat pay, on the recorded times (stored rounding settings are not used here either). */
const checkContext = (d: CountData): HoursContext => ({
  attendance: d.attendance, instancesById: new Map(d.instances.map((i) => [i.id, i])), range: d.range, tz: d.tz,
  places: d.places.map((p) => ({ ...p, roundShiftTimes: false })), workers: d.workers.map((w) => ({ ...w, roundMode: 'off' })),
});

export async function loadPay(gw: SheetsGateway, month: string, tz: string, count: CountOptions = COUNT_DEFAULT, now = Date.now()): Promise<PayData> {
  const { from, until } = monthRange(month, todayISO(tz, new Date(now)));
  if (!until) return { month, from, until, count, people: [], fix: [], clashes: [], uncovered: 0, noHolidays: [], premium: [] };
  const range = { from, to: until };
  const [d, adjustments] = await Promise.all([loadCountData(gw, range, tz, now), listAdjustments(gw, range)]);
  const lines = countLines(d, count), rate = rateOf(d);
  const fix = lines.filter((l) => l.state === 'missing' || l.state === 'noOut'), waiting = new Set(fix.map((l) => l.phone));
  const people = d.workers.map((w): PayPerson & { active: boolean } => {
    const phone = normalizePhone(w.phone), approvedUntil = w.hoursApprovedUntil ?? '';
    const own = lines.filter((l) => l.phone === phone && (l.state === 'ok' || l.state === 'typed'));
    const extra = adjustments.filter((a) => normalizePhone(a.employeePhone) === phone);
    // Hours at their coefficient times the rate, exact to the minute, rounded once at the end.
    const p = computePay('hourly', Number(w.payRate) || 0, own.map((l) => ({ date: l.date, hours: l.paid, rate: rate(l) })), extra);
    return {
      phone: w.phone, name: w.name || w.phone, hours: total(own, (l) => l.hours), premium: total(own, (l) => l.premium), plan: total(own, (l) => l.planned),
      typed: total(own.filter((l) => l.state === 'typed'), (l) => l.hours), money: { gross: p.gross, bonus: p.bonuses, penalty: p.penalties, net: p.net }, approvedUntil,
      state: waiting.has(phone) ? 'fix' : approvedUntil >= until ? 'approved' : 'ready',
      active: w.active || own.length > 0 || extra.length > 0, // someone archived in the middle of the month still gets paid for it
    };
  }).filter((p) => p.active && (p.hours || p.money!.gross || p.money!.bonus || p.money!.penalty || p.state === 'fix')).map(({ active: _, ...p }) => p);
  return {
    month, from, until, count, people, fix: recordRows(d, fix), clashes: recordRows(d, lines.filter((l) => l.clash)),
    uncovered: count.mode === 'actual' ? 0 : total(uncoveredShifts(d, lines), (u) => u.hours), noHolidays: yearsWithoutHolidays(from, until), premium: premiumCheck(checkContext(d)),
  };
}

/** Approves everyone chosen who has nothing left to fix. Never moves an approval back. Returns the names left out. */
export async function approvePay(gw: SheetsGateway, month: string, phones: string[], tz: string, now = Date.now()): Promise<{ approved: number; skipped: string[] }> {
  const d = await loadPay(gw, month, tz, COUNT_DEFAULT, now);
  const want = new Set(phones.map(normalizePhone));
  let approved = 0;
  const skipped: string[] = [];
  for (const p of d.people.filter((x) => want.has(normalizePhone(x.phone)))) {
    if (p.state === 'fix') { skipped.push(p.name); continue; }
    if (p.approvedUntil < d.until) await setHoursApprovedUntil(gw, p.phone, d.until);
    approved++;
  }
  return { approved, skipped };
}

/** "The normal rate is right": marks the shifts of this site that would have counted as Shabbat, so nobody is asked again. */
export async function settlePremium(gw: SheetsGateway, month: string, site: string, tz: string, now = Date.now()): Promise<number> {
  const { from, until } = monthRange(month, todayISO(tz, new Date(now)));
  if (!until) return 0;
  const ctx = checkContext(await loadCountData(gw, { from, to: until }, tz, now));
  const ids = new Set(ctx.attendance.filter((a) => premiumCheck({ ...ctx, attendance: [a] }).some((r) => r.site === site)).map((a) => a.instanceId));
  // Only Shabbat is settled: what the shift says about holidays stays.
  const settled = (id: string) => serializeShiftPremium({ ...parseShiftPremium(ctx.instancesById.get(id)?.premium), shabbat: 'off' });
  for (const id of ids) await updateInstance(gw, id, { premium: settled(id) });
  return ids.size;
}
