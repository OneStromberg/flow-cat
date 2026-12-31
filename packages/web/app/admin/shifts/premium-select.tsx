'use client';

import type { PlaceRest } from '@scourage/worklog-core';
import type { EachChoice, PremiumChoice } from '../../../lib/premium-choice';

/**
 * Shabbat and holiday control of one shift (or a template's default). Each of the two follows the place, or is counted or
 * not counted for this shift; or every hour of the shift counts at a coefficient of 150–200%. Shown to admins only,
 * because it changes what is paid. `rest` is the setting of the shift's place, when the page knows it.
 */
export function PremiumSelect({ choice, setChoice, id, hint, rest }: { choice: PremiumChoice; setChoice: (c: PremiumChoice) => void; id: string; hint?: string; rest?: PlaceRest }) {
  const counts = (own: EachChoice, place: boolean | undefined) => (own === '' ? place : own === 'on');
  const each = (kind: 'shabbat' | 'holidays', label: string) => (
    <div>
      <label className="block text-xs text-gray-500" htmlFor={`${id}-${kind}`}>{label}</label>
      <select
        id={`${id}-${kind}`}
        value={choice[kind]}
        onChange={(e) => setChoice({ ...choice, [kind]: e.target.value as EachChoice })}
        className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
      >
        <option value="">{rest ? `As the place: ${rest[kind] ? 'count' : "don't count"}` : 'As the place'}</option>
        <option value="on">Count</option>
        <option value="off">Don&apos;t count</option>
      </select>
    </div>
  );
  return (
    <div className="rounded-lg border border-gray-200 p-3">
      <p className="text-sm font-medium text-gray-700">Shabbat &amp; holiday hours</p>
      {!choice.every && (
        <>
          <div className="mt-1 grid grid-cols-1 gap-3 sm:grid-cols-2">
            {each('shabbat', 'Shabbat hours')}
            {each('holidays', 'Holiday hours')}
          </div>
          {rest && counts(choice.shabbat, rest.shabbat) && (
            <p className="mt-1 text-xs text-gray-500">Shabbat at this place: {rest.weeklyStart} – {rest.weeklyEnd}, {Math.round(rest.multiplier * 100)}%.</p>
          )}
          {rest && counts(choice.holidays, rest.holidays) && rest.days.length === 0 && (
            <p className="mt-1 text-xs text-amber-700">This place has no special days yet, so there are no holiday hours to count. Add them on the page of the place.</p>
          )}
        </>
      )}
      <label className="mt-2 flex items-center gap-2 text-sm text-gray-700">
        <input type="checkbox" checked={choice.every} onChange={(e) => setChoice({ ...choice, every: e.target.checked })} className="h-4 w-4 rounded border-gray-300" />
        Count every hour of this shift at a coefficient
      </label>
      {choice.every && (
        <div className="mt-2 flex items-center gap-2">
          <label className="text-xs text-gray-500" htmlFor={`${id}-percent`}>Coefficient</label>
          <input
            id={`${id}-percent`}
            type="number"
            inputMode="numeric"
            value={choice.percent}
            onChange={(e) => setChoice({ ...choice, percent: e.target.value })}
            min={150}
            max={200}
            step={5}
            placeholder="150"
            className="w-24 rounded-lg border border-gray-300 px-2 py-2 text-sm"
          />
          <span className="text-sm text-gray-600">% (150–200)</span>
        </div>
      )}
      <p className="mt-1 text-xs text-gray-500">
        {choice.every ? 'All hours of the shift are shown as holiday hours.' : '“Count” uses the hours and the coefficients saved at the place. Holiday hours come from its special days.'}
        {hint && ` ${hint}`}
      </p>
    </div>
  );
}
