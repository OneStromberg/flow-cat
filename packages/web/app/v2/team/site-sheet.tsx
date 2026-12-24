'use client';

import { useState } from 'react';
import type { TeamSite } from '../../../lib/v2/team';
import { callTo, plural, post, Problem, TextField } from '../parts';
import { Icon, Sheet } from '../ui';

export function SiteSheet({ s, onClose, onSaved }: { s: TeamSite; onClose: () => void; onSaved: (text: string) => void }) {
  const [name, setName] = useState(s.contactName), [phone, setPhone] = useState(s.contactPhone);
  const [busy, setBusy] = useState(false), [problem, setProblem] = useState('');
  const page = `/admin/places/${encodeURIComponent(s.name)}`;
  async function save() {
    setBusy(true); setProblem('');
    const r = await post('/api/v2/team', { action: 'contact', site: s.name, name, phone });
    setBusy(false);
    if (r.ok) onSaved('Contact saved. Guards see it now.'); else setProblem(r.error);
  }
  return (
    <Sheet title={<bdi>{s.name}</bdi>} onClose={onClose}>
      <p><bdi>{s.address}</bdi></p>
      <p>{s.shifts ? `${plural(s.shifts, 'shift')} today${s.open ? `, ${s.open} open` : ''}${s.late ? `, ${s.late} late` : ''}.` : 'No shifts today.'}</p>
      <div><h3>Contact for guards</h3><p><small>Guards see this name and call this number. Without one they get the company number.</small></p></div>
      <TextField label="Name" value={name} onChange={setName} />
      <TextField label="Phone" type="tel" value={phone} onChange={setPhone} />
      <Problem text={problem} />
      {(name !== s.contactName || phone !== s.contactPhone) && <button type="button" className="btn pri" disabled={busy} onClick={() => void save()}><Icon name="check" /><span>{busy ? 'Saving…' : 'Save contact'}</span></button>}
      {s.contactPhone && phone === s.contactPhone && <a className="btn soft" href={callTo(s.contactPhone)}><Icon name="phone" /><span>Call</span></a>}
      <a className="btn out" href={`${page}/briefing`} target="_blank" rel="noreferrer"><Icon name="info" /><span>Instructions and photos (current page)</span></a>
      <a className="btn out" href={`${page}/edit`} target="_blank" rel="noreferrer"><Icon name="edit" /><span>Address, zone, pay (current page)</span></a>
      <button type="button" className="btn soft" onClick={onClose}>Close</button>
    </Sheet>
  );
}
