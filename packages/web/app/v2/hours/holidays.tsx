'use client';

import { useState } from 'react';
import type { Holiday } from '@scourage/worklog-core';
import { longDay, post, Problem, TextField, useServer } from '../parts';
import { Icon, Sheet } from '../ui';

/** Days marked in lists and reports. An admin types them in: the app never works out holiday dates itself. */
export function Holidays({ today, onClose, toast }: { today: string; onClose: () => void; toast: (s: string) => void }) {
  const { data, error, mutate } = useServer<{ holidays: Holiday[] }>('/api/v2/holidays');
  const [date, setDate] = useState(''), [name, setName] = useState(''), [busy, setBusy] = useState(false), [problem, setProblem] = useState('');
  async function send(body: Record<string, unknown>, text: string) {
    setBusy(true); setProblem('');
    const r = await post('/api/v2/holidays', body);
    setBusy(false);
    if (!r.ok) return setProblem(r.error);
    if (body.date) { setDate(''); setName(''); }
    toast(text);
    void mutate();
  }
  const list = data?.holidays ?? [];
  const sorted = [...list.filter((h) => h.date >= today), ...list.filter((h) => h.date < today).reverse()];
  return (
    <Sheet title="Holiday list" onClose={onClose}>
      <p>These days turn violet in the schedule, records and reports. They don’t change pay: that is set on each site.</p>
      {!data && <p role="status">{error ? 'The list could not load. Check the connection.' : 'Loading…'}</p>}
      {data && !list.length && <p>No days yet.</p>}
      {sorted.length > 0 && <div className="list tall">{sorted.map((h) => <div key={h.id} className="row"><span className="t"><b><bdi>{h.name}</bdi></b><small>{longDay(h.date)} {h.date.slice(0, 4)}</small></span><button type="button" className="ic" disabled={busy} aria-label={`Remove ${h.name}`} onClick={() => void send({ action: 'remove', id: h.id }, `${h.name} removed.`)}><Icon name="trash" /></button></div>)}</div>}
      <TextField label="Date" type="date" value={date} onChange={setDate} />
      <TextField label="Name" value={name} onChange={setName} />
      <Problem text={problem} />
      <button type="button" className="btn pri" disabled={busy || !date || !name.trim()} onClick={() => void send({ date, name }, `${name.trim()} added.`)}><Icon name="plus" /><span>Add this day</span></button>
      <button type="button" className="btn out" onClick={onClose}>Close</button>
    </Sheet>
  );
}
