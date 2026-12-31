import { createShiftCalculator } from './hours-report.ts';
import type { HoursContext } from './hours-tables.ts';
import { DEFAULT_REST } from './place-rest.ts';
import { parseShiftPremium } from './shift-premium.ts';

export interface PremiumCheckRow { site: string; hours: number; visits: number }

/**
 * Places that count no Shabbat hours but where people worked inside Fri 16:00 – Sun 04:00 (the usual weekly
 * rest; the check only warns, it never decides pay): a place that was forgotten pays no premium without anyone
 * noticing, so Reports lists them. A place whose Shabbat box is on is not listed, and neither are hours that count as
 * holiday hours or a shift someone has already decided about (its Shabbat hours, or every hour of it).
 */
export function premiumCheck(ctx: HoursContext): PremiumCheckRow[] {
  const off = new Set(ctx.places.filter((p) => !p.rest.shabbat).map((p) => p.name));
  // The same calculation, as if every place that counts no Shabbat hours counted the usual weekly rest.
  const usual = { shabbat: true, weeklyStart: DEFAULT_REST.weeklyStart, weeklyEnd: DEFAULT_REST.weeklyEnd };
  const probe = ctx.places.map((p) => (p.rest.shabbat ? p : { ...p, rest: { ...p.rest, ...usual } }));
  const calc = createShiftCalculator({ ...ctx, places: probe });
  const bySite = new Map<string, { exact: number; visits: number }>();
  for (const a of ctx.attendance) {
    const shift = calc(a);
    if (!shift || !off.has(shift.site) || shift.shabbatHoursExact <= 0) continue;
    if (parseShiftPremium(ctx.instancesById.get(a.instanceId)?.premium).shabbat !== '') continue;
    const cur = bySite.get(shift.site) ?? { exact: 0, visits: 0 };
    bySite.set(shift.site, { exact: cur.exact + shift.shabbatHoursExact, visits: cur.visits + 1 });
  }
  return [...bySite.entries()]
    .map(([site, v]) => ({ site, hours: Math.round(v.exact * 100) / 100, visits: v.visits }))
    .sort((x, y) => y.hours - x.hours || x.site.localeCompare(y.site));
}
