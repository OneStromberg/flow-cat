/**
 * The Shabbat/holiday choice of a shift (or a template's default) as the form holds it. The stored value is
 * '' (follow the place), 'off', or 'on:<coefficient>'; the server parses and checks it again. This file has no
 * imports from the core package so client components can use it.
 */
export type PremiumChoice = { mode: 'follow' | 'off' | 'on'; percent: string };

export function choiceFromValue(value: string | undefined): PremiumChoice {
  const v = (value ?? '').trim().toLowerCase();
  if (v === 'off') return { mode: 'off', percent: '' };
  const m = /^on:(\d+(?:\.\d+)?)$/.exec(v);
  if (m) return { mode: 'on', percent: String(Math.round(Number(m[1]) * 100)) };
  return { mode: 'follow', percent: '' };
}

/** The request body for the API. A blank coefficient is left out, which the server reads as 150%. */
export function choiceToBody(c: PremiumChoice): { mode: PremiumChoice['mode']; multiplier?: number } {
  return { mode: c.mode, multiplier: c.mode === 'on' && c.percent.trim() !== '' ? Number(c.percent) / 100 : undefined };
}

export const PREMIUM_LABELS: Record<PremiumChoice['mode'], string> = {
  follow: "Follow the place's setting",
  on: 'Count all hours of this shift as Shabbat/holiday',
  off: "Don't count Shabbat/holiday hours for this shift",
};
