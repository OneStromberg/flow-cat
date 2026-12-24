'use client';

import { useState } from 'react';
import { formatHM } from '@scourage/worklog-core/hours-text';
import type { PersonDetail } from '../../../lib/v2/team';
import { callTo, Confirm, day, localPhone, plural, post, Problem, shortDay, useServer } from '../parts';
import { Icon, Sheet } from '../ui';

export function PersonSheet({ phone, name, hours, archived, admin, onClose, onSaved }: {
  phone: string; name: string; hours?: number; archived: boolean; admin: boolean; onClose: () => void; onSaved: (text: string) => void;
}) {
  const { data: d, error } = useServer<PersonDetail>(`/api/v2/team?phone=${encodeURIComponent(phone)}`);
  const [ask, setAsk] = useState(false), [busy, setBusy] = useState(false), [problem, setProblem] = useState('');
  async function send(action: 'archive' | 'restore') {
    setBusy(true); setProblem('');
    const r = await post('/api/v2/team', { action, phone });
    setBusy(false);
    if (!r.ok) { setAsk(false); return setProblem(r.error); }
    const freed = Number(r.freed) || 0;
    onSaved(action === 'restore' ? `${name} is back on the team.` : r.deleted ? `${name} is deleted.` : `${name} is archived.${freed ? ` ${plural(freed, 'shift')} now need${freed === 1 ? 's' : ''} a guard.` : ' Past hours stay.'}`);
  }
  return (
    <Sheet title={<bdi>{name}</bdi>} onClose={onClose}>
      <p><span className="nw">{localPhone(phone)}</span>{archived && '. Archived'}</p>
      <div className="pair">
        <a className="btn pri" href={callTo(phone)}><Icon name="phone" /><span>Call</span></a>
        <a className="btn soft" href={`sms:+${phone}`}><Icon name="msg" /><span>SMS</span></a>
      </div>
      {!d && <p role="status">{error ? 'The details could not load. Check the connection.' : 'Loading…'}</p>}
      {d && (
        <>
          {hours !== undefined && <div className="tot"><div>This month<b>{formatHM(hours)} hours</b></div><span>{d.approvedUntil ? `Approved up to ${day(d.approvedUntil)}` : 'Not approved yet'}</span></div>}
          {!archived && (
            <div><h3>Coming shifts</h3>
              {d.coming.length ? <div className="list">{d.coming.map((s) => <div key={s.id} className="row"><span className="t"><b>{shortDay(s.date)}</b><small><bdi>{s.location}</bdi></small></span><span className="n">{s.start}–{s.end}</span></div>)}</div> : <p>None planned.</p>}
              {d.comingTotal > d.coming.length && <p><small>And {d.comingTotal - d.coming.length} more.</small></p>}
            </div>
          )}
          <p><small>{d.places.length ? <>Works at {d.places.map((p, i) => <span key={p}>{i > 0 && ', '}<bdi>{p}</bdi></span>)}. </> : ''}{d.telegram ? 'Telegram connected.' : 'No Telegram.'} {d.lastSeen ? `Last opened the app ${day(d.lastSeen)}.` : 'Has not opened the app yet.'}</small></p>
          <Problem text={problem} />
          <a className="btn out" href={`/admin/workers/${encodeURIComponent(phone)}`} target="_blank" rel="noreferrer"><Icon name="edit" /><span>Details, rate, documents (current page)</span></a>
          {admin && archived && <button type="button" className="btn pri" disabled={busy} onClick={() => void send('restore')}>Bring back to the team</button>}
          {admin && !archived && (ask
            ? <Confirm busy={busy} yes={d.history ? `Yes, archive ${name}` : `Yes, delete ${name}`} onYes={() => void send('archive')} onNo={() => setAsk(false)}
              ask={<>{d.comingTotal > 0 && `${plural(d.comingTotal, 'coming shift')} will need another guard. `}{d.templates > 0 && 'Weekly templates stop planning them. '}{d.history ? 'They can’t log in any more. Past hours and pay stay, and you can bring them back.' : 'There are no records, so this deletes the person for good.'}</>} />
            : <button type="button" className="btn out" onClick={() => setAsk(true)}><Icon name="trash" /><span>{d.history ? 'Archive' : 'Delete'}</span></button>)}
        </>
      )}
      <button type="button" className="btn soft" onClick={onClose}>Close</button>
    </Sheet>
  );
}
