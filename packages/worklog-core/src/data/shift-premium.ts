import { DEFAULT_REST, MIN_REST_MULTIPLIER, MAX_REST_MULTIPLIER, type PlaceRest } from './place-rest.ts';

/**
 * Shabbat and holiday control for a single shift (and a default on a shift template), stored as one short value:
 *   ''                          follow the place's own setting (the usual case)
 *   'shabbat:on,holidays:off'   either of the two decided for this shift, whatever the box of the place says; one that is
 *                               not named follows the place. "on" uses the times and the coefficients saved at the place
 *   'off'                       neither of the two
 *   'on:1.75'                   every hour of this shift is premium at that coefficient (150–200%), whatever the place says
 */
export type ShiftChoice = '' | 'on' | 'off';
export interface ShiftPremium {
  /** The coefficient of "count every hour of this shift", or null. */
  all: number | null;
  shabbat: ShiftChoice;
  holidays: ShiftChoice;
}

/** The coefficient of "count every hour of this shift" when none is given. */
export const DEFAULT_ON_MULTIPLIER = MIN_REST_MULTIPLIER;

const FOLLOW: ShiftPremium = { all: null, shabbat: '', holidays: '' };
const EACH = /^(?:shabbat:(on|off))?(?:(?:^|,)holidays:(on|off))?$/;
const inRange = (n: number) => Number.isFinite(n) && n >= MIN_REST_MULTIPLIER - 1e-9 && n <= MAX_REST_MULTIPLIER + 1e-9;
const r3 = (n: number) => Math.round(n * 1000) / 1000;

/** The value as a choice, or null when it is not one of the forms above. */
function read(raw: string): ShiftPremium | null {
  const s = raw.trim().toLowerCase();
  if (s === 'off') return { all: null, shabbat: 'off', holidays: 'off' };
  const all = /^on:(\d+(?:\.\d+)?)$/.exec(s);
  if (all) return inRange(Number(all[1])) ? { ...FOLLOW, all: r3(Number(all[1])) } : null;
  const each = EACH.exec(s);
  return each && { all: null, shabbat: (each[1] ?? '') as ShiftChoice, holidays: (each[2] ?? '') as ShiftChoice };
}

/** Reads a stored value; anything unreadable follows the place. */
export const parseShiftPremium = (raw: string | undefined | null): ShiftPremium => read(raw ?? '') ?? { ...FOLLOW };

export function serializeShiftPremium(p: ShiftPremium): string {
  if (p.all !== null) return `on:${r3(p.all)}`;
  if (p.shabbat === 'off' && p.holidays === 'off') return 'off';
  return [p.shabbat && `shabbat:${p.shabbat}`, p.holidays && `holidays:${p.holidays}`].filter(Boolean).join(',');
}

/** True when the stored text is one of the forms (so a bad value never reaches a sheet). */
export const isShiftPremiumValue = (s: string): boolean => read(s) !== null;

/** The setting of the place as this shift counts it: a choice made for the shift wins over the box of the place. */
export function restForShift(rest: PlaceRest | undefined, p: ShiftPremium): PlaceRest {
  const place = rest ?? DEFAULT_REST;
  return {
    ...place,
    shabbat: p.shabbat === '' ? place.shabbat : p.shabbat === 'on',
    holidays: p.holidays === '' ? place.holidays : p.holidays === 'on',
  };
}

/**
 * Checks an admin's choice and returns the value to store: { mode: 'each', shabbat, holidays } with '' | 'on' | 'off' for
 * each, or { mode: 'on', multiplier? } to count every hour (150% when no coefficient is given). 'follow' and 'off' are what
 * a page opened before the two were split sends.
 */
export function validateShiftPremium(input: unknown): { ok: true; value: string } | { ok: false; error: string } {
  const o = (input ?? {}) as Record<string, unknown>;
  const isChoice = (v: unknown): v is ShiftChoice => v === '' || v === 'on' || v === 'off';
  if (o.mode === 'each' && isChoice(o.shabbat) && isChoice(o.holidays)) {
    return { ok: true, value: serializeShiftPremium({ all: null, shabbat: o.shabbat, holidays: o.holidays }) };
  }
  if (o.mode === 'follow') return { ok: true, value: '' };
  if (o.mode === 'off') return { ok: true, value: 'off' };
  if (o.mode === 'on') {
    const blank = o.multiplier === undefined || o.multiplier === null || o.multiplier === '';
    const all = blank ? DEFAULT_ON_MULTIPLIER : Number(o.multiplier);
    if (!inRange(all)) return { ok: false, error: `Enter a coefficient from ${MIN_REST_MULTIPLIER * 100}% to ${MAX_REST_MULTIPLIER * 100}%` };
    return { ok: true, value: serializeShiftPremium({ ...FOLLOW, all }) };
  }
  return { ok: false, error: 'Choose how Shabbat and holiday hours count for this shift' };
}
