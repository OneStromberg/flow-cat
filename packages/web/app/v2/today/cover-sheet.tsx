'use client';

import { useEffect, useState } from 'react';
import { formatHM } from '@scourage/worklog-core/hours-text';
import type { Candidate, CoverError } from '../../../lib/v2/cover';
import type { Person, Slot } from '../../../lib/v2/today';
import { Icon, Sheet, telHref } from '../ui';

/** Which place to fill, and whom the new guard replaces. `stays`: that guard worked part of the shift, so they stay on it. */
export interface CoverFor { slot: Slot; replace: Person | null; stays: boolean }

const TOP = 3;
const post = (body: unknown) => fetch('/api/v2/cover', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

export function CoverSheet({ want, testMode, onClose }: { want: CoverFor; testMode: boolean; onClose: () => void }) {
  const { slot, replace, stays } = want;
  const [people, setPeople] = useState<Candidate[] | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [done, setDone] = useState<{ asked: number } | { assigned: Candidate } | null>(null);
  const ref = { instanceId: slot.instanceId, replace: replace?.phone ?? '' };

  const why = (e: CoverError | undefined) => e === 'shift gone' ? 'This shift was cancelled or is over.'
    : e === 'not free' ? 'This guard is no longer free at that time. Choose someone else.'
      : e === 'taken' ? 'Someone has just taken this shift.'
        : e === 'nobody reachable' ? (testMode ? 'Nobody was messaged: in test mode only testers get messages, and none of these guards is a tester.' : 'None of them has connected Telegram. Call them, or assign one directly.')
          : 'It didn’t work. Check the connection and try again.';

  async function send(body: Record<string, unknown>): Promise<{ ok?: boolean; error?: CoverError; people?: Candidate[]; sent?: number } | null> {
    setProblem('');
    try { return await (await post({ ...ref, ...body })).json(); } catch { return null; }
  }
  useEffect(() => {
    let gone = false;
    void send({ action: 'list' }).then((r) => {
      if (gone) return;
      if (!r?.ok || !r.people) { setPeople([]); return setProblem(why(r?.error)); }
      setPeople(r.people);
      setPicked(r.people.filter((p) => p.canMessage).slice(0, TOP).map((p) => p.phone));
    });
    return () => { gone = true; };
    // Loads once: the sheet is mounted anew for every shift.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const chosen = people?.filter((p) => picked.includes(p.phone)) ?? [];
  const reachable = chosen.filter((p) => p.canMessage);

  async function ask() {
    setBusy(true);
    const r = await send({ action: 'ask', phones: reachable.map((p) => p.phone) });
    if (r?.ok) setDone({ asked: r.sent ?? 0 }); else setProblem(why(r?.error));
    setBusy(false);
  }
  async function assign(p: Candidate) {
    setBusy(true);
    const r = await send({ action: 'assign', phone: p.phone });
    if (r?.ok) setDone({ assigned: p }); else setProblem(why(r?.error));
    setBusy(false);
  }

  const where = <p><bdi>{slot.location}</bdi>, {slot.date.slice(8)}.{slot.date.slice(5, 7)}, <span className="nw">{slot.start}–{slot.end}</span></p>;
  if (done && 'asked' in done) {
    return (
      <Sheet title={`Offered to ${done.asked} guard${done.asked === 1 ? '' : 's'}`} onClose={onClose}>
        {where}
        <div className="line ok"><Icon name="check" /><span>The first yes gets the shift. You’ll see it on this page.</span></div>
        <button type="button" className="btn pri" onClick={onClose}>Done</button>
      </Sheet>
    );
  }
  if (done) {
    return (
      <Sheet title={<><bdi>{done.assigned.name}</bdi> is on the shift</>} onClose={onClose}>
        {where}
        <p>FlowCat didn’t message them. Call to let them know.</p>
        <a className="btn pri" href={telHref(`+${done.assigned.phone}`)}><Icon name="phone" /><span>Call</span></a>
        <button type="button" className="btn out" onClick={onClose}>Done</button>
      </Sheet>
    );
  }
  return (
    <Sheet title="Who can take this shift?" onClose={onClose}>
      {where}
      {replace && <p>{stays ? <><bdi>{replace.name}</bdi> keeps the hours already worked.</> : <><bdi>{replace.name}</bdi> comes off this shift when someone takes it.</>}</p>}
      {!people && <p role="status">Looking for free guards…</p>}
      {people?.length === 0 && !problem && <p>No free guards. Everyone is on another shift or on leave.</p>}
      {!!people?.length && (
        <div className="list" style={{ maxHeight: '46vh', overflowY: 'auto' }}>
          {people.map((p) => {
            const on = picked.includes(p.phone);
            return (
              <div key={p.phone} style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                <button type="button" className="row" aria-pressed={on} onClick={() => setPicked(on ? picked.filter((x) => x !== p.phone) : [...picked, p.phone])}>
                  <span className="ck"><Icon name="check" /></span>
                  <span className="t"><b><bdi>{p.name}</bdi></b><small>{p.knows ? 'Knows this site' : 'New to this site'}. {formatHM(p.hours)} hours this month{p.canMessage ? '' : '. No Telegram'}</small></span>
                </button>
                <a className="ic" href={telHref(`+${p.phone}`)} aria-label={`Call ${p.name}`}><Icon name="phone" /></a>
              </div>
            );
          })}
        </div>
      )}
      {!!people?.length && <p><small>Guards on another shift at that time, or on approved leave, are not listed.</small></p>}
      {testMode && <p className="held">Test mode: offers reach testers only. Assigning is real.</p>}
      {problem && <div className="line now" role="alert"><Icon name="alert" /><span>{problem}</span></div>}
      {!!people?.length && (
        <>
          <button type="button" className="btn pri" disabled={busy || !reachable.length} onClick={() => void ask()}>
            <Icon name="msg" /><span>{reachable.length ? `Ask ${reachable.length} guard${reachable.length === 1 ? '' : 's'}` : chosen.length ? 'No Telegram: call or assign' : 'Choose a guard'}</span>
          </button>
          {chosen.length === 1 && <button type="button" className="btn out" disabled={busy} onClick={() => void assign(chosen[0])}><span>Assign <bdi>{chosen[0].name}</bdi> without asking</span></button>}
        </>
      )}
    </Sheet>
  );
}
