'use client';

import { useState } from 'react';
import { formatHM } from '@scourage/worklog-core/hours-text';
import type { RecordRow } from '../../../lib/v2/records';
import { isTime } from '../../../lib/v2/time';
import { callTo, Confirm, longDay, post, Problem, TimeField } from '../parts';
import { Icon, Sheet } from '../ui';
import { StatePill } from './records';

/** One line of Records: change the times, fill in what is missing, or delete it. */
export function RecordSheet({ r, admin, onClose, onSaved, onAdd }: { r: RecordRow; admin: boolean; onClose: () => void; onSaved: (text: string) => void; onAdd?: () => void }) {
  const empty = r.state === 'missing' || r.state === 'absent' || r.state === 'due';
  const [from, setFrom] = useState(r.in || (empty ? r.start : '')), [to, setTo] = useState(r.out || (empty || r.state === 'noOut' ? r.end : ''));
  const [ask, setAsk] = useState(false), [busy, setBusy] = useState(false), [problem, setProblem] = useState('');
  const send = async (body: Record<string, unknown>, text: string) => {
    setBusy(true); setProblem('');
    const res = await post('/api/v2/records', { id: r.id, entryId: r.entryId, instanceId: r.instanceId, phone: r.phone, ...body });
    setBusy(false);
    if (res.ok) onSaved(text); else { setProblem(res.error); setAsk(false); }
  };
  return (
    <Sheet title={<bdi>{r.name}</bdi>} onClose={onClose}>
      <p><bdi>{r.location}</bdi>, {longDay(r.date)}.{r.start && <> Planned <span className="nw">{r.start}–{r.end}</span>.</>}{r.state === 'ok' && <> {formatHM(r.hours)} hours{r.by ? <>, entered by <bdi>{r.by}</bdi></> : ''}.</>}</p>
      <div><StatePill state={r.state} /></div>
      {r.state === 'typed' ? (
        <>
          <p>Typed by hand{r.in && <>: <span className="nw">{r.in}–{r.out}</span></>}, not checked in. {formatHM(r.hours)} hours count in reports and pay, marked as typed.</p>
          {r.clash && <div className="line next"><Icon name="alert" /><span>{r.overlap > 0 ? `${formatHM(r.overlap)} overlaps another record of this guard and is counted once.` : 'This guard also has a record without a check-out at that time.'}</span></div>}
          <Problem text={problem} />
          {onAdd && <button type="button" className="btn pri" onClick={onAdd}><Icon name="edit" /><span>Correct the times</span></button>}
        </>
      ) : r.state === 'open' ? <p>Still on the shift. The times can be changed after the check-out.</p> : r.state === 'due' ? <p>The shift is on and there is no check-in yet. You can check in for the guard under Today.</p> : (
        <>
          <div className="pair"><TimeField label="Arrived" value={from} onChange={setFrom} /><TimeField label="Left" value={to} onChange={setTo} /></div>
          {r.approved && <div className="line next"><Icon name="info" /><span>These hours are approved already. The change counts anyway, and your name is kept.</span></div>}
          <Problem text={problem} />
          <button type="button" className="btn pri" disabled={busy || !isTime(from) || !isTime(to)} onClick={() => void send({ action: 'save', in: from, out: to }, empty ? 'Record added.' : 'Saved. Hours recounted.')}><Icon name="check" /><span>{busy ? 'Saving…' : 'Save'}</span></button>
          {r.state === 'missing' && <button type="button" className="btn out" disabled={busy} onClick={() => void send({ action: 'absent' }, 'Marked as not worked.')}>Didn’t work</button>}
        </>
      )}
      {(r.id || r.entryId) && admin && (ask
        ? <Confirm busy={busy} ask="It leaves the hours, reports and pay. Who deleted it, and when, is kept." yes={r.entryId ? 'Yes, delete these hours' : 'Yes, delete this record'} onYes={() => void send({ action: 'delete' }, r.entryId ? 'Typed hours deleted.' : 'Record deleted.')} onNo={() => setAsk(false)} />
        : <button type="button" className="btn out" onClick={() => setAsk(true)}><Icon name="trash" /><span>{r.entryId ? 'Delete these hours' : 'Delete record'}</span></button>)}
      <a className="btn soft" href={callTo(r.phone)}><Icon name="phone" /><span>Call</span></a>
    </Sheet>
  );
}
