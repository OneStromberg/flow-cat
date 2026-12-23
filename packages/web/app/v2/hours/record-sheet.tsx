'use client';

import { useState } from 'react';
import type { RecordRow } from '../../../lib/v2/records';
import { isTime } from '../../../lib/v2/time';
import { callTo, Confirm, longDay, post, Problem, TimeField } from '../parts';
import { Icon, Sheet } from '../ui';
import { hoursText, RecordPill } from './records';

/** One line of Records: change the times, fill in what is missing, or delete it. */
export function RecordSheet({ r, admin, onClose, onSaved, onAdd }: { r: RecordRow; admin: boolean; onClose: () => void; onSaved: (text: string) => void; onAdd?: () => void }) {
  const empty = r.state === 'missing' || r.state === 'absent';
  const [from, setFrom] = useState(r.in || (empty ? r.start : '')), [to, setTo] = useState(r.out || (empty || r.state === 'noOut' ? r.end : ''));
  const [ask, setAsk] = useState(false), [busy, setBusy] = useState(false), [problem, setProblem] = useState('');
  const send = async (body: Record<string, unknown>, text: string) => {
    setBusy(true); setProblem('');
    const res = await post('/api/v2/records', { id: r.id, instanceId: r.instanceId, phone: r.phone, ...body });
    setBusy(false);
    if (res.ok) onSaved(text); else { setProblem(res.error); setAsk(false); }
  };
  return (
    <Sheet title={<bdi>{r.name}</bdi>} onClose={onClose}>
      <p><bdi>{r.location}</bdi>, {longDay(r.date)}.{r.start && <> Planned <span className="nw">{r.start}–{r.end}</span>.</>}{r.state === 'ok' && <> {hoursText(r.hours)}{r.by ? <>, entered by <bdi>{r.by}</bdi></> : ''}.</>}</p>
      {RecordPill({ r }) && <div><RecordPill r={r} /></div>}
      {r.state === 'typed' ? (
        <>
          <p>The guard typed <span className="nw">{r.in}–{r.out}</span> by hand. Typed hours are not in reports or payroll. Add them as hours to count them.</p>
          {onAdd && <button type="button" className="btn pri" onClick={onAdd}><Icon name="plus" /><span>Add as hours</span></button>}
        </>
      ) : r.state === 'open' ? <p>Still on the shift. The times can be changed after the check-out.</p> : (
        <>
          <div className="pair"><TimeField label="Arrived" value={from} onChange={setFrom} /><TimeField label="Left" value={to} onChange={setTo} /></div>
          {r.approved && <div className="line next"><Icon name="info" /><span>These hours are approved already. The change counts anyway, and your name is kept.</span></div>}
          <Problem text={problem} />
          <button type="button" className="btn pri" disabled={busy || !isTime(from) || !isTime(to)} onClick={() => void send({ action: 'save', in: from, out: to }, empty ? 'Record added.' : 'Saved. Hours recounted.')}><Icon name="check" /><span>{busy ? 'Saving…' : 'Save'}</span></button>
          {r.state === 'missing' && <button type="button" className="btn out" disabled={busy} onClick={() => void send({ action: 'absent' }, 'Marked as not worked.')}>Didn’t work</button>}
        </>
      )}
      {r.id && admin && (ask
        ? <Confirm busy={busy} ask="It leaves the hours, reports and payroll. Who deleted it, and when, is kept." yes="Yes, delete this record" onYes={() => void send({ action: 'delete' }, 'Record deleted.')} onNo={() => setAsk(false)} />
        : <button type="button" className="btn out" onClick={() => setAsk(true)}><Icon name="trash" /><span>Delete record</span></button>)}
      <a className="btn soft" href={callTo(r.phone)}><Icon name="phone" /><span>Call</span></a>
    </Sheet>
  );
}
