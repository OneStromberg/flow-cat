import { MIN_REST_MULTIPLIER, MAX_REST_MULTIPLIER } from './place-rest.ts';

/**
 * Shabbat/holiday control for a single shift (and a default on a shift template), stored as one short value:
 *   ''          follow the place's own setting (the usual case)
 *   'off'       count no premium hours for this shift, whatever the place says
 *   'on:1.75'   every hour of this shift is premium at that coefficient (150–200%), even at a place that counts nothing
 */
export type ShiftPremiumMode = 'follow' | 'off' | 'on';
export interface ShiftPremium { mode: ShiftPremiumMode; multiplier: number }

/** The coefficient of "count all hours of this shift" when none is given. */
export const DEFAULT_ON_MULTIPLIER = MIN_REST_MULTIPLIER;

const FOLLOW: ShiftPremium = { mode: 'follow', multiplier: DEFAULT_ON_MULTIPLIER };
const inRange = (n: number) => Number.isFinite(n) && n >= MIN_REST_MULTIPLIER - 1e-9 && n <= MAX_REST_MULTIPLIER + 1e-9;
const r3 = (n: number) => Math.round(n * 1000) / 1000;

/** Reads a stored value; anything unreadable follows the place. */
export function parseShiftPremium(raw: string | undefined | null): ShiftPremium {
  const s = (raw ?? '').trim().toLowerCase();
  if (s === 'off') return { mode: 'off', multiplier: DEFAULT_ON_MULTIPLIER };
  const m = /^on:(\d+(?:\.\d+)?)$/.exec(s);
  if (m && inRange(Number(m[1]))) return { mode: 'on', multiplier: r3(Number(m[1])) };
  return { ...FOLLOW };
}

export function serializeShiftPremium(p: ShiftPremium): string {
  if (p.mode === 'off') return 'off';
  if (p.mode === 'on') return `on:${r3(p.multiplier)}`;
  return '';
}

/** True when the stored text is one of the three forms (so a bad value never reaches a sheet). */
export function isShiftPremiumValue(s: string): boolean {
  const t = s.trim();
  return t === '' || t === 'off' || (/^on:\d+(?:\.\d+)?$/.test(t) && parseShiftPremium(t).mode === 'on');
}

/**
 * Checks an admin's choice: { mode: 'follow' | 'off' | 'on', multiplier?: number } and returns the value to store.
 * "on" without a coefficient means 150%.
 */
export function validateShiftPremium(input: unknown): { ok: true; value: string } | { ok: false; error: string } {
  const o = (input ?? {}) as Record<string, unknown>;
  if (o.mode === 'follow') return { ok: true, value: '' };
  if (o.mode === 'off') return { ok: true, value: 'off' };
  if (o.mode === 'on') {
    const blank = o.multiplier === undefined || o.multiplier === null || o.multiplier === '';
    const multiplier = blank ? DEFAULT_ON_MULTIPLIER : Number(o.multiplier);
    if (!inRange(multiplier)) return { ok: false, error: `Enter a coefficient from ${MIN_REST_MULTIPLIER * 100}% to ${MAX_REST_MULTIPLIER * 100}%` };
    return { ok: true, value: serializeShiftPremium({ mode: 'on', multiplier }) };
  }
  return { ok: false, error: 'Choose how Shabbat and holiday hours count for this shift' };
}
