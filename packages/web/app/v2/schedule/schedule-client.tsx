'use client';

import { useState } from 'react';
import type { ScheduleData, ScheduleShift } from '../../../lib/v2/schedule';
import type { Slot } from '../../../lib/v2/today';
import { ManagerShell, type Me } from '../manager-shell';
import { byName, days, longDay, Offline, StatePill, useOpen, useServer, useToast, weekDay } from '../parts';
import { Icon } from '../ui';
import { CoverSheet, type CoverFor } from '../today/cover-sheet';
import { CleanUp } from './clean-up';
import { NewShift } from './new-shift';
import { ShiftSheet } from './shift-sheet';
import { Templates } from './templates';

const shift = (iso: string, n: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const weekend = (iso: string) => new Date(`${iso}T00:00:00Z`).getUTCDay() >= 5;
const TROUBLE = ['open', 'late', 'overdue', 'missed', 'cant'];
type Open = { k: 'shift'; id: string } | { k: 'new' } | { k: 'templates' } | { k: 'clean' };

export function ScheduleClient({ me, first }: { me: Me; first: ScheduleData }) {
  const [from, setFrom] = useState(first.days[0].date);
  const { data = first, error, mutate } = useServer<ScheduleData>(`/api/v2/schedule?week=${from}`, from === first.days[0].date ? first : undefined);
  const [picked, setPicked] = useState(first.today);
  const [open, setOpen, close] = useOpen<Open>();
  const [cover, setCover] = useState<CoverFor | null>(null);
  const [toast, setToast] = useToast();

  const shown = data.days.find((d) => d.date === picked) ?? data.days[0];
  const sites = [...new Set(data.days.flatMap((d) => d.shifts.map((s) => s.location)))].sort(byName);
  const current = open?.k === 'shift' ? data.days.flatMap((d) => d.shifts).find((s) => s.id === open.id) : undefined;
  const move = (n: number) => { const next = shift(from, n * 7); setFrom(next); setPicked(next <= data.today && data.today <= shift(next, 6) ? data.today : next); };
  const saved = (text: string) => { close(); setToast(text); void mutate(); };
  const find = (slot: Slot) => setCover({ slot, replace: slot.because?.person ?? null, stays: slot.because?.state === 'left' });

  return (
    <ManagerShell me={me} tab="schedule" sub={days(data.days[0].date, data.days[6].date)} actions={<button type="button" className="btn pri" onClick={() => setOpen({ k: 'new' })}><Icon name="plus" /><span>New shift</span></button>}>
      <Offline error={error} retry={() => void mutate()} />
      <div className="weekbar">
        <button type="button" className="ic" aria-label="Previous week" onClick={() => move(-1)}><span className="flip"><Icon name="chev" /></span></button>
        <div className="week">
          {data.days.map((d) => {
            const trouble = d.shifts.some((s) => s.slots.some((x) => TROUBLE.includes(x.state)));
            return (
              <button key={d.date} type="button" className={weekend(d.date) || d.holiday ? 'fs' : ''} aria-pressed={d.date === shown.date} onClick={() => setPicked(d.date)}
                aria-label={`${longDay(d.date)}${d.holiday ? `, ${d.holiday}` : ''}${trouble ? ', needs attention' : ''}`}>
                {weekDay(d.date)}<b>{Number(d.date.slice(8))}</b><i className={trouble ? 'o' : ''} />
              </button>
            );
          })}
        </div>
        <button type="button" className="ic" aria-label="Next week" onClick={() => move(1)}><Icon name="chev" /></button>
        {from !== first.days[0].date && <button type="button" className="lk" onClick={() => { setFrom(first.days[0].date); setPicked(data.today); }}>This week</button>}
      </div>

      {/* Phone: one day, by site */}
      <div className="only-phone col-gap">
        <h2 className="lab">{longDay(shown.date)}{shown.holiday && <span>{shown.holiday}</span>}</h2>
        {!shown.shifts.length && <p className="none">No shifts on this day.</p>}
        {[...new Set(shown.shifts.map((s) => s.location))].sort(byName).map((site) => (
          <div key={site} className="list">
            <p className="site-name"><bdi>{site}</bdi></p>
            {shown.shifts.filter((s) => s.location === site).map((s) => <ShiftRow key={s.id} s={s} onOpen={() => setOpen({ k: 'shift', id: s.id })} />)}
          </div>
        ))}
      </div>

      {/* Computer: the whole week, sites by days */}
      <div className="only-wide">
        {!sites.length ? <p className="none">No shifts in this week.</p> : (
          <div className="wk" role="table" aria-label="Week">
            <div role="row" className="wkr"><div role="columnheader" />{data.days.map((d) => <div key={d.date} role="columnheader" className={`dh ${weekend(d.date) || d.holiday ? 'fs' : ''} ${d.date === data.today ? 'td' : ''}`}>{weekDay(d.date)} <b>{Number(d.date.slice(8))}</b>{d.holiday && <small>{d.holiday}</small>}</div>)}</div>
            {sites.map((site) => (
              <div key={site} role="row" className="wkr">
                <div role="rowheader" className="sn" dir="auto">{site}</div>
                {data.days.map((d) => (
                  <div key={d.date} role="cell" className={`c ${weekend(d.date) || d.holiday ? 'fs' : ''}`}>
                    {d.shifts.filter((s) => s.location === site).map((s) => <ShiftChip key={s.id} s={s} onOpen={() => setOpen({ k: 'shift', id: s.id })} />)}
                  </div>
                ))}
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="foot-links">
        <button type="button" className="btn out" onClick={() => setOpen({ k: 'templates' })}><Icon name="swap" /><span>Weekly templates</span></button>
        <button type="button" className="btn out" onClick={() => setOpen({ k: 'clean' })}><Icon name="trash" /><span>Clean up shifts</span></button>
        <a className="btn out" href="/admin/shifts?view=month" target="_blank" rel="noreferrer"><Icon name="cal" /><span>Month view</span></a>
      </div>

      {current && !cover && <ShiftSheet key={current.id} s={current} admin={me.role === 'Admin'} onClose={close} onSaved={saved} onFind={find} />}
      {cover && <CoverSheet want={cover} testMode={me.testMode} onClose={() => { setCover(null); void mutate(); }} />}
      {open?.k === 'new' && <NewShift data={data} date={shown.date < data.today ? data.today : shown.date} onClose={close} onTemplates={() => setOpen({ k: 'templates' })}
        onSaved={(date) => { setFrom(shift(date, -new Date(`${date}T00:00:00Z`).getUTCDay())); setPicked(date); saved('Shift created for that day only.'); }} />}
      {open?.k === 'templates' && <Templates sites={data.sites} onClose={close} onChanged={() => void mutate()} toast={setToast} />}
      {open?.k === 'clean' && <CleanUp onClose={close} onDone={(n) => saved(`${n} empty shift${n === 1 ? '' : 's'} cancelled.`)} />}
      {toast}
    </ManagerShell>
  );
}

/** The one thing worth saying about a whole shift: its worst problem, else how it stands. */
const worst = (s: ScheduleShift): Slot | undefined => s.slots.find((x) => TROUBLE.includes(x.state)) ?? s.slots.find((x) => x.state === 'on') ?? s.slots[0];

function ShiftRow({ s, onOpen }: { s: ScheduleShift; onOpen: () => void }) {
  const w = worst(s);
  return (
    <button type="button" className="row" onClick={onOpen}>
      <span className="t"><b className="num">{s.start}–{s.end}</b><small>{s.slots.filter((x) => x.person && x.state !== 'left').map((x, i) => <span key={x.key}>{i > 0 && ', '}<bdi>{x.person!.name}</bdi></span>)}{!s.slots.some((x) => x.person) && 'Nobody assigned'}</small></span>
      {w && <StatePill slot={w} />}
    </button>
  );
}

function ShiftChip({ s, onOpen }: { s: ScheduleShift; onOpen: () => void }) {
  const w = worst(s);
  const bad = w && TROUBLE.includes(w.state);
  return (
    <button type="button" className={`chip ${bad ? 'next' : w?.state === 'on' ? 'ok' : ''}`} onClick={onOpen}>
      <span>{s.start}–{s.end}</span>
      {s.slots.filter((x) => x.person && !['left', 'cant'].includes(x.state)).map((x) => <b key={x.key}><bdi>{x.person!.name}</bdi></b>)}
      {bad && <em>{{ open: 'Needs a guard', late: 'Late', overdue: 'No check-out', missed: 'No record', cant: 'Can’t come' }[w.state as string]}</em>}
    </button>
  );
}
