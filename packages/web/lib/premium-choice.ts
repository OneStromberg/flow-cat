/**
 * The Shabbat and holiday choice of a shift (or a template's default) as the form holds it. The stored value is described
 * in the core package (shift-premium.ts); the server parses and checks it again. This file has no imports from the core
 * package so client components can use it.
 */
export type EachChoice = '' | 'on' | 'off';
export type PremiumChoice = {
  /** '' = as the place. Kept while "every hour" is ticked, so that unticking it brings them back. */
  shabbat: EachChoice;
  holidays: EachChoice;
  /** Count every hour of the shift at `percent` (blank = 150%), whatever the two say. */
  every: boolean;
  percent: string;
};

export function choiceFromValue(value: string | undefined): PremiumChoice {
  const v = (value ?? '').trim().toLowerCase();
  if (v === 'off') return { shabbat: 'off', holidays: 'off', every: false, percent: '' };
  const all = /^on:(\d+(?:\.\d+)?)$/.exec(v);
  if (all) return { shabbat: '', holidays: '', every: true, percent: String(Math.round(Number(all[1]) * 100)) };
  const of = (name: string) => (new RegExp(`(?:^|,)${name}:(on|off)(?:,|$)`).exec(v)?.[1] ?? '') as EachChoice;
  return { shabbat: of('shabbat'), holidays: of('holidays'), every: false, percent: '' };
}

/** The request body for the API. A blank coefficient is left out, which the server reads as 150%. */
export function choiceToBody(c: PremiumChoice): { mode: 'on'; multiplier?: number } | { mode: 'each'; shabbat: EachChoice; holidays: EachChoice } {
  if (c.every) return { mode: 'on', multiplier: c.percent.trim() !== '' ? Number(c.percent) / 100 : undefined };
  return { mode: 'each', shabbat: c.shabbat, holidays: c.holidays };
}
