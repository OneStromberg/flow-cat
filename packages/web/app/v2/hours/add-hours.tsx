'use client';

import { useState } from 'react';
import type { TeamData } from '../../../lib/v2/team';
import type { Overlap } from '../../../lib/v2/records';
import { isTime } from '../../../lib/v2/time';
import { byName, Chip, Group, PickField, PickSheet, post, Problem, shortDay, TextField, TimeField, useOpen, useServer } from '../parts';
import { Icon, Sheet } from '../ui';
import { move } from './records';

/** `replaces`: hours typed by hand that the new times take the place of. */
export interface AddStart { phone?: string; name?: string; site?: string; date?: string; in?: string; out?: string; replaces?: string }

/** Hours for someone who couldn't check in. They count like any other record. */
export function AddHours({ today, start, onClose, onSaved }: {
  today: string; start: AddStart; onClose: () => void; onSaved: (text: string) => void;
}) {
  const team = useServer<TeamData>('/api/v2/team');
  const [guard, setGuard] = useState(start.phone ? { id: start.phone, name: start.name ?? '' } : null);
  const [site, setSite] = useState(start.site ?? ''), [date, setDate] = useState(start.date ?? move(today, -1));
  const [from, setFrom] = useState(start.in ?? ''), [to, setTo] = useState(start.out ?? '');
  const [pick, setPick, closePick] = useOpen<'guard' | 'site'>();
  const [clash, setClash] = useState<Overlap | null>(null), [busy, setBusy] = useState(false), [problem, setProblem] = useState('');
  const near = [0, 1, 2, 3].map((n) => move(today, -n));
  const change = <T,>(set: (v: T) => void) => (v: T) => { set(v); setClash(null); setProblem(''); };

  async function save(force: boolean) {
    setBusy(true); setProblem('');
    const r = await post('/api/v2/records', { action: 'add', phone: guard?.id, location: site, date, in: from, out: to, force, replaces: start.replaces });
    setBusy(false);
    if (r.ok) return onSaved(`Hours ${start.replaces ? 'corrected' : 'added'} for ${guard?.name}.`);
    if (r.overlap) return setClash(r.overlap as Overlap);
    setProblem(r.error);
  }
  return (
    <Sheet title={start.replaces ? 'Correct the hours' : 'Add hours'} onClose={onClose}>
      <PickField label="Guard" value={guard?.name ?? ''} onClick={() => setPick('guard')} />
      <PickField label="Site" value={site} onClick={() => setPick('site')} />
      <Group title="Day">
        <div className="opts">{near.map((d, i) => <Chip key={d} on={d === date} onClick={() => change(setDate)(d)}>{i === 0 ? 'Today' : shortDay(d).replace(/ \w+$/, '')}</Chip>)}</div>
        <TextField label="Another day" type="date" max={today} value={near.includes(date) ? '' : date} onChange={(v) => change(setDate)(v || today)} />
      </Group>
      <div className="pair"><TimeField label="Start" value={from} onChange={change(setFrom)} /><TimeField label="End" value={to} onChange={change(setTo)} /></div>
      {clash && <div className="line next" role="alert"><Icon name="alert" /><span><bdi>{guard?.name}</bdi> already has <span className="nw">{clash.in}–{clash.out || 'now'}</span> at <bdi>{clash.location}</bdi> on {shortDay(clash.date)}. If you save, both count.</span></div>}
      <Problem text={problem} />
      <p><small>{start.replaces ? 'Takes the place of the hours the guard typed, marked with your name.' : 'Counts in reports and pay, marked with your name.'}</small></p>
      <button type="button" className="btn pri" disabled={busy || !guard || !site || !isTime(from) || !isTime(to)} onClick={() => void save(!!clash)}><Icon name="check" /><span>{busy ? 'Saving…' : clash ? 'Save anyway' : start.replaces ? 'Save' : 'Add hours'}</span></button>
      <button type="button" className="btn out" onClick={onClose}>Cancel</button>
      {pick === 'guard' && <PickSheet title="Choose a guard" onClose={closePick} onPick={(o) => { change(setGuard)(o); closePick(); }}
        options={team.data ? [...team.data.people].sort((a, b) => byName(a.name, b.name)).map((p) => ({ id: p.phone, name: p.name })).concat(team.data.archived.map((p) => ({ id: p.phone, name: p.name, note: 'Archived' }))) : null} />}
      {pick === 'site' && <PickSheet title="Choose a site" onClose={closePick} onPick={(o) => { change(setSite)(o.id); closePick(); }} options={team.data ? team.data.sites.map((s) => ({ id: s.name, name: s.name })).sort((a, b) => byName(a.name, b.name)) : null} />}
    </Sheet>
  );
}
