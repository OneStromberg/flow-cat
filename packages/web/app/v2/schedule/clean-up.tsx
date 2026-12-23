'use client';

import { useEffect, useState } from 'react';
import type { IdleReason, IdleShift } from '@scourage/worklog-core';
import { days, plural, post, Problem, useServer } from '../parts';
import { Icon, Sheet } from '../ui';

const WHY: Record<IdleReason, string> = {
  'old time': 'An old time. The weekly template has changed since.', 'template ended': 'The weekly template has ended.', 'template deleted': 'The weekly template was deleted.', 'site closed': 'The site is closed.',
};

/** Coming shifts that nobody needs. Nothing is cancelled until the manager says so. */
export function CleanUp({ onClose, onDone }: { onClose: () => void; onDone: (n: number) => void }) {
  const { data, error } = useServer<{ shifts: IdleShift[] }>('/api/v2/cleanup');
  const [off, setOff] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false), [problem, setProblem] = useState('');
  useEffect(() => setProblem(error ? 'The list could not load. Check the connection.' : ''), [error]);
  const groups = new Map<string, IdleShift[]>();
  for (const s of data?.shifts ?? []) { const k = `${s.location}|${s.start}–${s.end}|${s.reason}`; groups.set(k, [...(groups.get(k) ?? []), s]); }
  const ids = [...groups].filter(([k]) => !off.has(k)).flatMap(([, list]) => list.map((s) => s.id));

  return (
    <Sheet title={data && !groups.size ? 'Nothing to clean up' : 'Clean up shifts'} onClose={onClose}>
      <p>Coming shifts that nobody needs. A shift with a guard, a record or hours is never listed.</p>
      {!data && !error && <p role="status">Looking…</p>}
      {groups.size > 0 && (
        <div className="list tall">
          {[...groups].map(([k, list]) => (
            <button key={k} type="button" className="row" aria-pressed={!off.has(k)} onClick={() => setOff((o) => { const n = new Set(o); if (!n.delete(k)) n.add(k); return n; })}>
              <span className="ck"><Icon name="check" /></span>
              <span className="t"><b><bdi>{list[0].location}</bdi>, <span className="nw">{list[0].start}–{list[0].end}</span></b><small>{WHY[list[0].reason]} {days(list[0].date, list[list.length - 1].date)}</small></span>
              <span className="n">{list.length}</span>
            </button>
          ))}
        </div>
      )}
      <Problem text={problem} />
      {groups.size > 0 && (
        <button type="button" className="btn pri" disabled={!ids.length || busy} onClick={async () => {
          setBusy(true);
          const r = await post('/api/v2/cleanup', { ids });
          setBusy(false);
          if (r.ok) onDone(Number(r.cancelled)); else setProblem(r.error);
        }}><Icon name="trash" /><span>{ids.length ? `Cancel ${plural(ids.length, 'empty shift')}` : 'Choose what to cancel'}</span></button>
      )}
      <button type="button" className="btn out" onClick={onClose}>Close</button>
    </Sheet>
  );
}
