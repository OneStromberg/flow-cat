'use client';

import { useState } from 'react';
import type { Holiday, StateHoliday } from '@scourage/worklog-core';
import { longDay, post, Problem, TextField, useServer } from '../parts';
import { Icon, Sheet } from '../ui';

/** Official holidays come built in, from the state calendar. Special days are the company's own and typed in by an admin. */
export function Holidays({ today, onClose, toast }: { today: string; onClose: () => void; toast: (s: string) => void }) {
  const { data, error, mutate } = useServer<{ official: StateHoliday[]; special: Holiday[] }>('/api/v2/holidays');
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
  const special = [...(data?.special ?? [])].sort((a, b) => Number(a.date < today) - Number(b.date < today) || a.date.localeCompare(b.date));
  const years = [...new Set(data?.official.map((h) => h.date.slice(0, 4)))].join(', ');
  return (
    <Sheet title="Holidays and special days" onClose={onClose}>
      {!data && <p role="status">{error ? 'The list could not load. Check the connection.' : 'Loading…'}</p>}
      {data && (
        <>
          <h3>Official holidays, {years}</h3>
          <p>From the state calendar. At sites that count Shabbat hours they are paid like Shabbat: from the evening before, at the same coefficient. Other hours for one of them can be set on the site.</p>
          <div className="list days">{data.official.map((h) => <div key={h.date} className="row"><i className="dc hol" /><span className="t"><b>{h.name}</b><small>{longDay(h.date)} {h.date.slice(0, 4)}</small></span></div>)}</div>
          <h3>Special days</h3>
          <p>Your own days. Here they only get a colour. Pay for them is set on each site.</p>
          {special.length > 0 && <div className="list days">{special.map((h) => <div key={h.id} className="row"><i className="dc spc" /><span className="t"><b><bdi>{h.name}</bdi></b><small>{longDay(h.date)} {h.date.slice(0, 4)}</small></span><button type="button" className="ic" disabled={busy} aria-label={`Remove ${h.name}`} onClick={() => void send({ action: 'remove', id: h.id }, `${h.name} removed.`)}><Icon name="trash" /></button></div>)}</div>}
        </>
      )}
      <TextField label="Date" type="date" value={date} onChange={setDate} />
      <TextField label="Name" value={name} onChange={setName} />
      <Problem text={problem} />
      <button type="button" className="btn pri" disabled={busy || !date || !name.trim()} onClick={() => void send({ date, name }, `${name.trim()} added.`)}><Icon name="plus" /><span>Add this day</span></button>
      <button type="button" className="btn out" onClick={onClose}>Close</button>
    </Sheet>
  );
}
