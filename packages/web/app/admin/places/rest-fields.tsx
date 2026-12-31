'use client';

import { Time24 } from '../time24';
import { FieldError, INPUT_CLASS } from './place-fields';
import type { RestDayForm, RestForm } from '../../../lib/rest-form';

/**
 * "Count Shabbat hours" and "Count holiday hours" of a place, both off until ticked: the place's own weekly window with
 * its coefficient, and any single days (a holiday outside the religious calendar, election day…).
 * The form state and its conversion to the request body live in lib/rest-form.ts.
 */

const WEEKDAYS: Array<[value: string, label: string]> = [
  ['Sun', 'Sunday'], ['Mon', 'Monday'], ['Tue', 'Tuesday'], ['Wed', 'Wednesday'], ['Thu', 'Thursday'], ['Fri', 'Friday'], ['Sat', 'Saturday'],
];
// The coefficient range the server accepts (150% to 200%); the server checks it again.
const MIN_PERCENT = 150;
const MAX_PERCENT = 200;
const BILLING_MIN_PERCENT = 100;

const SMALL = 'mt-1 w-full rounded-lg border border-gray-300 px-2 py-2 text-sm';

function Percent({ value, onChange, id, min = MIN_PERCENT, max = MAX_PERCENT }: { value: string; onChange: (v: string) => void; id: string; min?: number; max?: number }) {
  return (
    <div className="mt-1 flex items-center gap-2">
      <input
        id={id}
        type="number"
        inputMode="numeric"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        min={min}
        max={max}
        step={5}
        className="w-24 rounded-lg border border-gray-300 px-2 py-2 text-sm"
      />
      <span className="text-sm text-gray-600">% ({min}–{max})</span>
    </div>
  );
}

/** The "Count night hours" box of a place: off until ticked. */
export function NightField({ checked, setChecked }: { checked: boolean; setChecked: (v: boolean) => void }) {
  return (
    <div className="rounded-lg border border-gray-200 p-3">
      <label className="flex items-center gap-2 text-sm font-medium text-gray-700">
        <input type="checkbox" checked={checked} onChange={(e) => setChecked(e.target.checked)} />
        Count night hours
      </label>
      <p className="mt-1 text-xs text-gray-500">
        A shift with at least 2 hours between 22:00 and 6:00 is a night shift: 7 regular hours, the rest is overtime in the By site and By worker reports. Pay does not change. A single shift can have its own setting.
      </p>
    </div>
  );
}

export function RestFields({ rest, setRest, errors = {} }: { rest: RestForm; setRest: (r: RestForm) => void; errors?: Record<string, string> }) {
  const setDay = (i: number, patch: Partial<RestDayForm>) =>
    setRest({ ...rest, days: rest.days.map((d, k) => (k === i ? { ...d, ...patch } : d)) });
  const addDay = () =>
    setRest({ ...rest, days: [...rest.days, { label: '', startDate: '', startTime: '00:00', endDate: '', endTime: '23:59', percent: rest.percent }] });

  // A part with a refused value stays open while its box is off: the whole setting is checked and kept.
  const shabbatOpen = rest.shabbat || !!(errors.restWeeklyStart || errors.restWeeklyEnd || errors.restMultiplier);
  const holidaysOpen = rest.holidays || !!errors.restDays;

  return (
    <div className="space-y-4 rounded-lg border border-gray-200 p-3">
      <p className="text-xs text-gray-500">
        Shabbat and holiday hours are counted apart and paid at their coefficient while their box is on. Off: they are regular hours. A single shift can have its own setting.
      </p>
      <div>
        <label className="flex items-center gap-2 text-sm font-medium text-gray-700">
          <input type="checkbox" checked={rest.shabbat} onChange={(e) => setRest({ ...rest, shabbat: e.target.checked })} />
          Count Shabbat hours
        </label>
        {shabbatOpen && (
          <div className="mt-2">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-gray-500" htmlFor="rest-start-day">From</label>
                <select id="rest-start-day" value={rest.startDay} onChange={(e) => setRest({ ...rest, startDay: e.target.value })} className={SMALL}>
                  {WEEKDAYS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                </select>
                <Time24 ariaLabel="Weekly rest starts at" value={rest.startTime} onChange={(v) => setRest({ ...rest, startTime: v })} />
                <FieldError message={errors.restWeeklyStart} />
              </div>
              <div>
                <label className="block text-xs text-gray-500" htmlFor="rest-end-day">Until</label>
                <select id="rest-end-day" value={rest.endDay} onChange={(e) => setRest({ ...rest, endDay: e.target.value })} className={SMALL}>
                  {WEEKDAYS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                </select>
                <Time24 ariaLabel="Weekly rest ends at" value={rest.endTime} onChange={(v) => setRest({ ...rest, endTime: v })} />
                <FieldError message={errors.restWeeklyEnd} />
              </div>
            </div>
            <label className="mt-3 block text-xs text-gray-500" htmlFor="rest-percent">Coefficient</label>
            <Percent id="rest-percent" value={rest.percent} onChange={(v) => setRest({ ...rest, percent: v })} />
            <FieldError message={errors.restMultiplier} />
          </div>
        )}
      </div>

      <div>
        <label className="flex items-center gap-2 text-sm font-medium text-gray-700">
          <input type="checkbox" checked={rest.holidays} onChange={(e) => setRest({ ...rest, holidays: e.target.checked })} />
          Count holiday hours
        </label>
        {holidaysOpen && (
          <div className="mt-2">
            <p className="text-xs text-gray-500">
              Special days: a holiday, election day… Each has its own hours and coefficient. Only the days added here are counted. An hour on both Shabbat and a special day is a holiday hour.
            </p>
            {rest.days.map((d, i) => (
              <div key={i} className="mt-2 space-y-2 rounded-lg bg-gray-50 p-2">
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    aria-label={`Special day ${i + 1} name`}
                    value={d.label}
                    onChange={(e) => setDay(i, { label: e.target.value })}
                    className={`${INPUT_CLASS} mt-0`}
                    placeholder="Name (optional), e.g. Election day"
                    maxLength={80}
                  />
                  <button
                    type="button"
                    onClick={() => setRest({ ...rest, days: rest.days.filter((_, k) => k !== i) })}
                    className="shrink-0 rounded-lg border border-gray-300 px-2 py-2 text-sm text-red-700"
                    aria-label={`Remove special day ${i + 1}`}
                  >
                    Remove
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs text-gray-500">From</label>
                    <input type="date" aria-label={`Special day ${i + 1} starts on`} value={d.startDate} onChange={(e) => setDay(i, { startDate: e.target.value })} className={SMALL} />
                    <Time24 ariaLabel={`Special day ${i + 1} starts at`} value={d.startTime} onChange={(v) => setDay(i, { startTime: v })} />
                  </div>
                  <div>
                    <label className="block text-xs text-gray-500">Until</label>
                    <input type="date" aria-label={`Special day ${i + 1} ends on`} value={d.endDate} onChange={(e) => setDay(i, { endDate: e.target.value })} className={SMALL} />
                    <Time24 ariaLabel={`Special day ${i + 1} ends at`} value={d.endTime} onChange={(v) => setDay(i, { endTime: v })} />
                  </div>
                </div>
                <div>
                  <label className="block text-xs text-gray-500" htmlFor={`rest-day-percent-${i}`}>Coefficient</label>
                  <Percent id={`rest-day-percent-${i}`} value={d.percent} onChange={(v) => setDay(i, { percent: v })} />
                </div>
              </div>
            ))}
            <FieldError message={errors.restDays} />
            <button type="button" onClick={addDay} className="mt-2 rounded-lg border border-gray-300 px-3 py-2 text-sm text-gray-800">
              + Add a special day
            </button>
          </div>
        )}
      </div>

      {(rest.shabbat || rest.holidays || errors.restBillingMultiplier) && (
        <div>
          <label className="block text-xs text-gray-500" htmlFor="rest-billing-percent">Coefficient for the client&apos;s bill</label>
          <Percent id="rest-billing-percent" min={BILLING_MIN_PERCENT} max={MAX_PERCENT} value={rest.billingPercent} onChange={(v) => setRest({ ...rest, billingPercent: v })} />
          <p className="mt-1 text-xs text-gray-500">100% = the client does not pay the Shabbat and holiday premium. Used in the client Summary table only.</p>
          <FieldError message={errors.restBillingMultiplier} />
        </div>
      )}
    </div>
  );
}
