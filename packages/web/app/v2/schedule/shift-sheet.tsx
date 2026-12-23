'use client';

import { useState } from 'react';
import type { ScheduleShift } from '../../../lib/v2/schedule';
import type { Slot } from '../../../lib/v2/today';
import { isTime } from '../../../lib/v2/time';
import { callTo, Confirm, longDay, plural, post, Problem, StatePill, TimeField } from '../parts';
import { Icon, Sheet } from '../ui';

/** One shift: who is on it, its times, and cancelling it. */
export function ShiftSheet({ s, admin, onClose, onSaved, onFind }: { s: ScheduleShift; admin: boolean; onClose: () => void; onSaved: (text: string) => void; onFind: (slot: Slot) => void }) {
  const [start, setStart] = useState(s.start), [end, setEnd] = useState(s.end), [need, setNeed] = useState(s.headcount);
  const [ask, setAsk] = useState<'' | 'cancel' | string>('');
  const [busy, setBusy] = useState(false), [problem, setProblem] = useState('');
  const recorded = (x: Slot) => ['on', 'done', 'left', 'overdue'].includes(x.state);
  const over = s.slots.every((x) => ['done', 'missed', 'absent', 'overdue'].includes(x.state)) && s.slots.length > 0;
  const people = s.slots.filter((x) => x.person);
  const changed = start !== s.start || end !== s.end || need !== s.headcount;

  async function send(body: Record<string, unknown>, text: string) {
    setBusy(true); setProblem('');
    const r = await post('/api/v2/shift', { id: s.id, ...body });
    setBusy(false);
    if (r.ok) onSaved(text); else { setProblem(r.error); setAsk(''); }
  }

  return (
    <Sheet title={<bdi>{s.location}</bdi>} onClose={onClose}>
      <p>{longDay(s.date)}, <span className="nw">{s.start}–{s.end}</span>{s.role && <>. <bdi>{s.role}</bdi></>}{!s.templateId && '. One day only'}</p>
      <div className="list">
        {s.slots.map((x) => (
          <div key={x.key} className="row">
            <span className="t"><b>{x.person ? <bdi>{x.person.name}</bdi> : 'Open place'}</b><small className="pills"><StatePill slot={x} /></small></span>
            {x.person && !recorded(x) && !over && <button type="button" className="lk" onClick={() => setAsk(x.person!.phone)}>Take off</button>}
            {x.person ? <a className="ic" href={callTo(x.person.phone)} aria-label={`Call ${x.person.name}`}><Icon name="phone" /></a>
              : <button type="button" className="btn pri fit" onClick={() => onFind(x)}>Find a guard</button>}
          </div>
        ))}
      </div>
      {people.filter((x) => x.person!.phone === ask).map((x) => (
        <Confirm key={x.key} busy={busy} ask={<><bdi>{x.person!.name}</bdi> comes off this shift, and the place opens up. FlowCat doesn’t tell them.</>} yes="Yes, take off"
          onYes={() => void send({ action: 'remove', phone: x.person!.phone }, `${x.person!.name} is off this shift.`)} onNo={() => setAsk('')} />
      ))}
      <Problem text={problem} />
      {over ? <a className="btn soft" href="/v2/hours">Open Hours to change what was recorded</a> : (
        <>
          <div className="pair"><TimeField label="Starts" value={start} onChange={setStart} /><TimeField label="Ends" value={end} onChange={setEnd} /></div>
          <div className="step"><span>Guards needed</span><button type="button" aria-label="Fewer" disabled={need < 2} onClick={() => setNeed(need - 1)}>−</button><b aria-live="polite">{need}</b><button type="button" aria-label="More" onClick={() => setNeed(need + 1)}>+</button></div>
          {changed && <button type="button" className="btn pri" disabled={busy || !isTime(start) || !isTime(end) || start === end} onClick={() => void send({ action: 'update', start, end, headcount: need }, 'Shift changed.')}><Icon name="check" /><span>Save</span></button>}
          {s.templateId && changed && <p><small>This changes only this day. Use Weekly templates to change every week.</small></p>}
          {ask === 'cancel'
            ? <Confirm busy={busy} ask={people.length ? `${plural(people.length, 'guard')} will lose this shift. FlowCat doesn’t tell them, so call.` : 'This shift will be cancelled.'} yes="Yes, cancel the shift" onYes={() => void send({ action: 'cancel' }, 'Shift cancelled.')} onNo={() => setAsk('')} />
            : <button type="button" className="btn out" onClick={() => setAsk('cancel')}><Icon name="trash" /><span>Cancel shift</span></button>}
          {admin && <a className="lk center" href={`/admin/shifts/instances/${encodeURIComponent(s.id)}`} target="_blank" rel="noreferrer">Shabbat and holiday pay (current page)</a>}
        </>
      )}
    </Sheet>
  );
}
