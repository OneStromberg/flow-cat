'use client';

import { useEffect, useState } from 'react';
import { formatHM } from '@scourage/worklog-core/hours-text';
import type { CountOptions } from '../../../lib/v2/count-options';
import { dayClass, dayLook, LOOK_NAMES } from '../../../lib/v2/day-look';
import type { RecordRow, RecordsData, RecordState } from '../../../lib/v2/records';
import { Chip, longDay, matches, Offline, Pill, plural, Search, shortDay, TextField, useOpen, useServer } from '../parts';
import { Icon, type IconName } from '../ui';
import type { AddStart } from './add-hours';
import { RecordSheet } from './record-sheet';

export interface HoursProps {
  admin: boolean; today: string; version: number; toast: (s: string) => void;
  /** How hours are counted: one choice for Approve and Report. */
  count: CountOptions; setCount: (o: CountOptions) => void;
  onAdd: (o: AddStart) => void;
}
export const move = (iso: string, n: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const dow = (iso: string) => new Date(`${iso}T00:00:00Z`).getUTCDay();

type Period = 'this' | 'last' | 'month' | 'dates';
export function rangeOf(p: Period, today: string, own: { from: string; to: string }): { from: string; to: string } {
  const sunday = move(today, -dow(today));
  if (p === 'this') return { from: sunday, to: today };
  if (p === 'last') return { from: move(sunday, -7), to: move(sunday, -1) };
  if (p === 'month') return { from: `${today.slice(0, 8)}01`, to: today };
  return own;
}

/** The same words and colours as on the current Attendance page, the ones that need someone first. */
const STATES: Array<[RecordState, string, 'ok' | 'next' | 'now' | 'off' | 'on' | 'wait' | undefined, IconName | undefined]> = [
  ['missing', 'No record', 'now', 'alert'], ['noOut', 'No check-out', 'next', 'alert'], ['due', 'Not checked in', 'wait', 'clock'], ['open', 'In progress', 'on', 'clock'],
  ['ok', 'Finished', 'ok', 'check'], ['typed', 'Typed by hand', 'off', 'edit'], ['absent', 'Didn’t work', undefined, undefined],
];
export function StatePill({ state, n }: { state: RecordState; n?: number }) {
  const [, text, look, icon] = STATES.find(([s]) => s === state)!;
  return <Pill look={look} icon={icon}>{text}{n !== undefined && ` ${n}`}</Pill>;
}
/** What else there is to know about a line: who recorded it, and hours that overlap. */
const recordedBy = (r: RecordRow) => (r.state === 'ok' || r.state === 'noOut' || r.state === 'open' ? r.by || 'Guard' : r.state === 'typed' ? 'Typed, not checked in' : '–');
const overlapText = (r: RecordRow) => (r.overlap > 0 ? `${formatHM(r.overlap)} overlaps, counted once` : r.clash ? 'Overlaps a record without a check-out' : '');

export function Records({ admin, today, version, toast, onAdd }: HoursProps) {
  const [period, setPeriod] = useState<Period>('this');
  const [own, setOwn] = useState({ from: move(today, -30), to: today });
  const [query, setQuery] = useState('');
  const [open, setOpen, close] = useOpen<RecordRow>();
  const { from, to } = rangeOf(period, today, own);
  const { data, error, mutate, isValidating } = useServer<RecordsData>(from <= to ? `/api/v2/records?from=${from}&to=${to}` : null);
  useEffect(() => { if (version) void mutate(); }, [version, mutate]);
  const rows = data?.rows.filter((r) => matches(query, r.name, r.location)) ?? [];
  const marks = data?.marks ?? {};
  const dates = [...new Set(rows.map((r) => r.date))].map((date) => ({ date, look: dayClass(dayLook(date, marks)), mark: marks[date]?.name ?? '', rows: rows.filter((r) => r.date === date) }));
  const sum = formatHM(rows.reduce((s, r) => s + Math.round(r.hours * 60), 0) / 60);
  const looks = new Set(dates.map((d) => dayLook(d.date, marks)));

  return (
    <>
      <div className="bar">
        <div className="opts" role="group" aria-label="Period">
          {([['this', 'This week'], ['last', 'Last week'], ['month', 'Month'], ['dates', 'Dates']] as const).map(([id, text]) => <Chip key={id} on={period === id} onClick={() => setPeriod(id)}>{text}</Chip>)}
        </div>
        <Search label="Search guard or site" value={query} onChange={setQuery} />
      </div>
      {period === 'dates' && <div className="pair" style={{ marginBottom: 12 }}><TextField label="From" type="date" max={own.to} value={own.from} onChange={(v) => v && setOwn({ ...own, from: v })} /><TextField label="To" type="date" min={own.from} max={today} value={own.to} onChange={(v) => v && setOwn({ ...own, to: v })} /></div>}
      <Offline error={error} retry={() => void mutate()} />
      {data?.shortened && <div className="line next"><Icon name="info" /><span>Up to 400 days fit at once, so the list starts on {shortDay(data.from)}.</span></div>}
      {!data ? <p className="none" role="status">{error ? '' : 'Loading…'}</p> : !rows.length && !isValidating && <p className="none">{query ? 'No records match.' : 'No records in this period.'}</p>}
      {rows.length > 0 && (
        <div className="pills sum">
          {STATES.map(([s]) => ({ s, n: rows.filter((r) => r.state === s).length })).filter((x) => x.n).map(({ s, n }) => <StatePill key={s} state={s} n={n} />)}
          <span className="nw">{sum} hours</span>
        </div>
      )}

      <div className="only-phone col-gap">
        {dates.map((d) => (
          <section key={d.date} className="col-gap" style={{ gap: 6 }}>
            <h2 className={`lab day ${d.look}`}>{longDay(d.date)}{d.mark && <span>{d.mark}</span>}</h2>
            <div className="list">
              {d.rows.map((r) => (
                <button key={r.key} type="button" className="row" onClick={() => setOpen(r)}>
                  <span className="t"><b><bdi>{r.name}</bdi></b><small><bdi>{r.location}</bdi>{r.by && <>, by <bdi>{r.by}</bdi></>}</small><small className="pills"><StatePill state={r.state} /></small>{overlapText(r) && <small>{overlapText(r)}</small>}</span>
                  <span className="n">
                    {r.in ? `${r.in}–${r.out || '…'}` : r.state === 'typed' ? formatHM(r.hours) : '–'}
                    <small>{r.in && (r.state === 'ok' || r.state === 'typed') && `${formatHM(r.hours)} hours`}</small>
                    {r.start && r.start !== r.in && <small>Planned {r.start}–{r.end}</small>}
                  </span>
                </button>
              ))}
            </div>
          </section>
        ))}
      </div>

      {rows.length > 0 && (
        <div className="only-wide list tb">
          <table>
            <thead><tr><th>Guard</th><th>Site</th><th>Arrived</th><th>Left</th><th className="r">Hours</th><th>Planned</th><th>Status</th><th>Recorded by</th><th><span className="vh">Change</span></th></tr></thead>
            {dates.map((d) => (
              <tbody key={d.date}>
                <tr className={`dayhead ${d.look}`}><th colSpan={9} scope="colgroup">{longDay(d.date)}{d.mark && <span>{d.mark}</span>}</th></tr>
                {d.rows.map((r) => (
                  <tr key={r.key}>
                    <td dir="auto"><b>{r.name}</b></td><td dir="auto">{r.location}</td>
                    <td className="big">{r.in || '–'}</td><td className="big">{r.out || '–'}</td><td className="r">{r.hours ? formatHM(r.hours) : '–'}</td><td className="nw"><small>{r.start ? `${r.start}–${r.end}` : '–'}</small></td>
                    <td><StatePill state={r.state} />{overlapText(r) && <small>{overlapText(r)}</small>}</td><td><small><bdi>{recordedBy(r)}</bdi></small></td>
                    <td className="r"><button type="button" className="ic" aria-label={`Change ${r.name}, ${shortDay(r.date)}`} onClick={() => setOpen(r)}><Icon name="edit" /></button></td>
                  </tr>
                ))}
              </tbody>
            ))}
            <tfoot><tr><td colSpan={4}>{plural(rows.length, 'line')}</td><td className="r">{sum}</td><td colSpan={4} /></tr></tfoot>
          </table>
        </div>
      )}
      {rows.length > 0 && <div className="key across">{LOOK_NAMES.filter(([l]) => looks.has(l)).map(([l, name]) => <span key={l}><i className={`dc ${l}`} />{name}</span>)}</div>}
      {open && <RecordSheet r={open} admin={admin} onClose={close} onSaved={(text) => { close(); toast(text); void mutate(); }}
        onAdd={() => { close(); onAdd({ phone: open.phone, name: open.name, site: open.location, date: open.date, in: open.in, out: open.out, replaces: open.entryId }); }} />}
    </>
  );
}
