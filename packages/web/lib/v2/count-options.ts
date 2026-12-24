/** How hours are counted, chosen where they are read: on Approve, in Report and in their files. Safe for browser code. */
export type CountMode = 'actual' | 'planned' | 'both';
export interface CountOptions {
  /** actual: recorded times. planned: the shift as planned. both: actual counts, the plan is shown beside it. */
  mode: CountMode;
  /** Times this many minutes from the plan, or closer, count as planned. 0 = no rounding. */
  round: number;
  /** Count arriving before the planned start. */
  early: boolean;
}
export const COUNT_DEFAULT: CountOptions = { mode: 'actual', round: 0, early: false };
export const MAX_ROUND = 120;

/** Reads the choices from a query string; anything odd falls back to the plain recorded times. */
export function countOptions(q: Record<string, unknown>): CountOptions {
  const mode = q.mode === 'planned' || q.mode === 'both' ? q.mode : 'actual';
  const mins = Math.floor(Number(q.round));
  // The plan has nothing to round: the same choice always gives the same options.
  return { mode, round: mode !== 'planned' && mins > 0 ? Math.min(mins, MAX_ROUND) : 0, early: mode !== 'planned' && q.early === '1' };
}
export const countQuery = (o: CountOptions): string => `mode=${o.mode}&round=${o.round}&early=${o.early ? 1 : 0}`;

/** "Actual times, rounded to the plan up to 10 min": said the same way on screen and in the files. */
export function describeCount(o: CountOptions): string {
  if (o.mode === 'planned') return 'Planned times';
  return [o.mode === 'both' ? 'Actual times, with the plan beside' : 'Actual times', o.round > 0 && `rounded to the plan up to ${o.round} min`, o.early && 'early arrival counted'].filter(Boolean).join(', ');
}
