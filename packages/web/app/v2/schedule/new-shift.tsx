'use client';

import { useEffect, useState } from 'react';
import { formatHM } from '@scourage/worklog-core/hours-text';
import type { Candidate } from '../../../lib/v2/cover';
import type { ScheduleData } from '../../../lib/v2/schedule';
import { isTime, spanMins } from '../../../lib/v2/time';
import { Chip, day, Group, PickSheet, post, Problem, shortDay, TextField, TimeField, useOpen } from '../parts';
import { Icon, Sheet } from '../ui';

const NEAR = 4;
const next = (iso: string, n: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/** One shift on one day: where, when, who. Weekly shifts live in Weekly templates. */
export function NewShift({ data, date: firstDate, onClose, onSaved, onTemplates }: { data: ScheduleData; date: string; onClose: () => void; onSaved: (date: string) => void; onTemplates: () => void }) {
  const [site, setSite] = useState(data.sites[0]?.name ?? '');
  const option = data.sites.find((s) => s.name === site);
  // Today, the first usual hours that have not begun; when all have, tomorrow.
  const ahead = option?.times.find((x) => x.start > data.clock);
  const [date, setDate] = useState(firstDate === data.today && option?.times.length && !ahead ? next(data.today, 1) : firstDate);
  const [time, setTime] = useState((firstDate === data.today && ahead) || (option?.times[0] ?? { start: '', end: '' }));
  const [own, setOwn] = useState(!option?.times.length);
  const [free, setFree] = useState<Candidate[] | null>(null);
  const [who, setWho] = useState<'first' | 'open' | Candidate>('first');
  const [pick, setPick, closePick] = useOpen<'site' | 'guard'>();
  const [busy, setBusy] = useState(false), [problem, setProblem] = useState('');
  const ready = !!site && !!date && isTime(time.start) && isTime(time.end) && time.start !== time.end;
  const near = Array.from({ length: NEAR }, (_, n) => next(data.today, n));
  const recent = data.sites.slice(0, 4);

  // Who is free depends on the day and the times, so it is asked again whenever they change.
  useEffect(() => {
    setFree(null);
    if (!ready) return;
    let gone = false;
    const id = setTimeout(() => void post('/api/v2/shift', { action: 'free', location: site, date, ...time }).then((r) => { if (!gone) setFree(r.ok ? r.people as Candidate[] : []); }), 250);
    return () => { gone = true; clearTimeout(id); };
  }, [ready, site, date, time]);
  const chosen = who === 'open' ? null : who === 'first' ? free?.[0] ?? null : who;
  const taken = who !== 'open' && who !== 'first' && !!free && !free.some((p) => p.phone === who.phone);

  function goTo(name: string) {
    const to = data.sites.find((s) => s.name === name);
    setSite(name); setTime(to?.times[0] ?? { start: '', end: '' }); setOwn(!to?.times.length); setWho('first'); closePick();
  }
  async function create() {
    setBusy(true); setProblem('');
    const r = await post('/api/v2/shift', { action: 'create', location: site, date, ...time, phone: chosen?.phone ?? '' });
    setBusy(false);
    if (r.ok) onSaved(date); else setProblem(r.error);
  }

  return (
    <Sheet title="New shift" onClose={onClose}>
      <Group title="Where"><div className="opts">
        {[...recent, ...(recent.some((s) => s.name === site) || !option ? [] : [option])].map((s) => <Chip key={s.name} on={s.name === site} onClick={() => goTo(s.name)}><bdi>{s.name}</bdi></Chip>)}
        {data.sites.length > recent.length && <Chip on={false} onClick={() => setPick('site')}>All sites</Chip>}
      </div></Group>
      <Group title="When">
        <div className="opts">
          {near.map((d, i) => <Chip key={d} on={d === date} onClick={() => setDate(d)}>{i === 0 ? 'Today' : shortDay(d).replace(/ \w+$/, '')}</Chip>)}
        </div>
        <TextField label="Another day" type="date" min={data.today} value={near.includes(date) ? '' : date} onChange={(v) => setDate(v || data.today)} />
        <div className="opts">
          {option?.times.map((x) => <Chip key={x.start + x.end} on={!own && x.start === time.start && x.end === time.end} onClick={() => { setTime(x); setOwn(false); }}>{x.start}–{x.end}</Chip>)}
          {!!option?.times.length && <Chip on={own} onClick={() => setOwn(true)}>Other hours</Chip>}
        </div>
        {own && <div className="pair"><TimeField label="Starts" value={time.start} onChange={(start) => setTime({ ...time, start })} /><TimeField label="Ends" value={time.end} onChange={(end) => setTime({ ...time, end })} /></div>}
        {ready && spanMins(time.start, time.end) > 14 * 60 && <div className="line next"><Icon name="info" /><span>That is {Math.round(spanMins(time.start, time.end) / 60)} hours. Check both times.</span></div>}
      </Group>
      <Group title="Who"><div className="opts">
        {free?.[0] && <Chip on={who === 'first'} onClick={() => setWho('first')}><bdi>{free[0].name}</bdi>, free</Chip>}
        {who !== 'open' && who !== 'first' && <Chip on onClick={() => {}}><bdi>{who.name}</bdi></Chip>}
        <Chip on={false} onClick={() => setPick('guard')}>Someone else</Chip>
        <Chip on={who === 'open' || (who === 'first' && free?.length === 0)} onClick={() => setWho('open')}>Leave open</Chip>
      </div></Group>
      {taken && <Problem text={`${(who as Candidate).name} is not free at that time. Choose someone else.`} />}
      <p><small>One day only. For a shift that repeats, use <button type="button" className="lk" onClick={onTemplates}>Weekly templates</button></small></p>
      <Problem text={problem} />
      <button type="button" className="btn pri stick" disabled={!ready || busy || taken || (who === 'first' && free === null)} onClick={() => void create()}>
        <span>{ready ? <>Create for {date === data.today ? 'today' : day(date)}, <span className="nw">{time.start}–{time.end}</span></> : 'Choose a site, a day and hours'}</span>
      </button>
      {pick === 'site' && <PickSheet title="Choose a site" options={data.sites.map((s) => ({ id: s.name, name: s.name }))} onPick={(o) => goTo(o.id)} onClose={closePick} />}
      {pick === 'guard' && <PickSheet title="Who is free at that time" empty="Nobody is free at that time." options={ready ? free?.map((p) => ({ id: p.phone, name: p.name, note: `${p.knows ? 'Knows this site' : 'New to this site'}. ${formatHM(p.hours)} hours this month` })) ?? null : []}
        onPick={(o) => { setWho(free!.find((p) => p.phone === o.id)!); closePick(); }} onClose={closePick} />}
    </Sheet>
  );
}
