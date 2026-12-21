'use client';

import { PREMIUM_LABELS, type PremiumChoice } from '../../../lib/premium-choice';

/**
 * Shabbat/holiday control of one shift (or a template's default): follow the place, count every hour of the shift
 * as premium at a coefficient of 150–200%, or count none. Shown to admins only, because it changes what is paid.
 */
export function PremiumSelect({ choice, setChoice, id, hint }: { choice: PremiumChoice; setChoice: (c: PremiumChoice) => void; id: string; hint?: string }) {
  return (
    <div className="rounded-lg border border-gray-200 p-3">
      <label className="block text-sm font-medium text-gray-700" htmlFor={id}>Shabbat &amp; holiday hours</label>
      <select
        id={id}
        value={choice.mode}
        onChange={(e) => setChoice({ ...choice, mode: e.target.value as PremiumChoice['mode'] })}
        className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
      >
        {(Object.keys(PREMIUM_LABELS) as PremiumChoice['mode'][]).map((m) => (
          <option key={m} value={m}>{PREMIUM_LABELS[m]}</option>
        ))}
      </select>
      {choice.mode === 'on' && (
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
      <p className="mt-1 text-xs text-gray-500">{hint ?? "Follow the place: the place's own Shabbat setting decides. The other two override it for this shift only."}</p>
    </div>
  );
}
