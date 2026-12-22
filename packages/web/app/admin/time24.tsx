'use client';

import { HOURS, MINUTES, joinDateTime, joinTime, splitDateTime, splitTime } from '../../lib/time24';

const SEL = 'rounded border border-gray-300 bg-white px-1.5 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-gray-400 disabled:opacity-40';

/** A 24-hour time picker (HH and MM lists). Unlike a native time input it never shows AM/PM, whatever the browser language. */
export function Time24({
  value, onChange, disabled, required, ariaLabel, className,
}: {
  value: string;
  onChange: (v: string) => void;
  disabled?: boolean;
  required?: boolean;
  ariaLabel?: string;
  className?: string;
}) {
  const { h, m } = splitTime(value);
  return (
    <span className={`inline-flex items-center gap-1 ${className ?? ''}`} dir="ltr" role="group" aria-label={ariaLabel}>
      <select
        className={SEL}
        value={h}
        disabled={disabled}
        required={required}
        aria-label={ariaLabel ? `${ariaLabel}, hour` : 'Hour'}
        onChange={(e) => onChange(joinTime(e.target.value, m))}
      >
        <option value="">--</option>
        {HOURS.map((x) => <option key={x} value={x}>{x}</option>)}
      </select>
      <span className="text-gray-500">:</span>
      <select
        className={SEL}
        value={m}
        disabled={disabled}
        required={required}
        aria-label={ariaLabel ? `${ariaLabel}, minutes` : 'Minutes'}
        onChange={(e) => onChange(joinTime(h, e.target.value))}
      >
        <option value="">--</option>
        {MINUTES.map((x) => <option key={x} value={x}>{x}</option>)}
      </select>
    </span>
  );
}

/** Date plus a 24-hour time, as one 'YYYY-MM-DDTHH:MM' value. Choosing a time with no date yet uses `defaultDate`. */
export function DateTime24({
  value, onChange, disabled, ariaLabel, defaultDate,
}: {
  value: string;
  onChange: (v: string) => void;
  disabled?: boolean;
  ariaLabel?: string;
  defaultDate?: string;
}) {
  const { date, time } = splitDateTime(value);
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      <input
        type="date"
        value={date}
        disabled={disabled}
        aria-label={ariaLabel ? `${ariaLabel}, date` : 'Date'}
        onChange={(e) => onChange(joinDateTime(e.target.value, time))}
        className="rounded border border-gray-300 px-2 py-1 text-sm disabled:opacity-40"
      />
      <Time24
        value={time}
        disabled={disabled}
        ariaLabel={ariaLabel}
        onChange={(t) => onChange(joinDateTime(date || defaultDate || '', t))}
      />
    </span>
  );
}
