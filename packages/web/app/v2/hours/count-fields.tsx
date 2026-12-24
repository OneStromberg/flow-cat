'use client';

import { useState } from 'react';
import { MAX_ROUND, type CountOptions } from '../../../lib/v2/count-options';
import { Chip, Group, Seg } from '../parts';
import { Icon } from '../ui';

const LIMITS = [5, 10, 15, 30];

/** How hours are counted. The same fields, and the same choice, on Approve and in Report. */
export function CountFields({ value: o, onChange }: { value: CountOptions; onChange: (o: CountOptions) => void }) {
  const [last, setLast] = useState(o.round || 10); // comes back when rounding is switched on again
  const round = (n: number) => { if (n) setLast(n); onChange({ ...o, round: n }); };
  return (
    <>
      <Group title="Count by">
        <Seg label="Count by" options={[['actual', 'Actual'], ['planned', 'Planned'], ['both', 'Both']]} value={o.mode} onChange={(mode) => onChange({ ...o, mode })} />
      </Group>
      {o.mode === 'both' && <p><small>Actual times count. The plan is shown beside them.</small></p>}
      {o.mode === 'planned' && <p><small>Every shift someone came to counts as planned.</small></p>}
      {o.mode !== 'planned' && (
        <div className="list tick">
          <button type="button" className="row" aria-pressed={o.round > 0} onClick={() => round(o.round ? 0 : last)}>
            <span className="ck"><Icon name="check" /></span><span className="t"><b>Round to the plan</b><small>Times close to the plan count as planned.</small></span>
          </button>
          {o.round > 0 && (
            <div className="limit" role="group" aria-label="How close, in minutes">
              <div className="opts">{LIMITS.map((n) => <Chip key={n} on={n === o.round} onClick={() => round(n)}>{n} min</Chip>)}</div>
              <label>Other<input type="text" inputMode="numeric" maxLength={3} aria-label="Minutes" value={o.round} onFocus={(e) => e.target.select()}
                onChange={(e) => { const n = Number(e.target.value.replace(/\D/g, '')); if (n > 0) round(Math.min(n, MAX_ROUND)); }} />min</label>
            </div>
          )}
          <button type="button" className="row" aria-pressed={o.early} onClick={() => onChange({ ...o, early: !o.early })}>
            <span className="ck"><Icon name="check" /></span><span className="t"><b>Count early arrival</b><small>Otherwise hours start at the planned time.</small></span>
          </button>
        </div>
      )}
    </>
  );
}
