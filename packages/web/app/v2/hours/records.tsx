'use client';

import { useEffect, useState } from 'react';
import type { RecordRow, RecordsData } from '../../../lib/v2/records';
import { Chip, matches, Offline, Pill, plural, Search, shortDay, TextField, useOpen, useServer } from '../parts';
import { Icon } from '../ui';
import { RecordSheet } from './record-sheet';

export interface HoursProps { admin: boolean; today: string; version: number; toast: (s: string) => void }
export const move = (iso: string, n: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const dow = (iso: string) => new Date(`${iso}T00:00:00Z`).getUTCDay();
export const special = (iso: string, holidays: Record<string, string>) => dow(iso) >= 5 || !!holidays[iso];
export const hoursText = (h: number) => { const m = Math.round(h * 60); return [Math.floor(m / 60) && `${Math.floor(m / 60)} h`, (m % 60 || !m) && `${m % 60} min`].filter(Boolean).join(' '); };

type Period = 'this' | 'last' | 'month' | 'dates';
export function rangeOf(p: Period, today: string, own: { from: string; to: string }): { from: string; to: string } {
  const sunday = move(today, -dow(today));
  if (p === 'this') return { from: sunday, to: today };
  if (p === 'last') return { from: move(sunday, -7), to: move(sunday, -1) };
  if (p === 'month') return { from: `${today.slice(0, 8)}01`, to: today };
  return own;
}

export function RecordPill({ r }: { r: RecordRow }) {
  if (r.state === 'missing') return <Pill look="next" icon="alert">No record</Pill>;
  if (r.state === 'noOut') return <Pill look="next" icon="alert">No check-out</Pill>;
  if (r.state === 'open') return <Pill look="ok" icon="check">On site</Pill>;
  if (r.state === 'absent') return <Pill>Didn’t work</Pill>;
  if (r.state === 'typed') return <Pill look="off">Typed by guard</Pill>;
  return null;
}

export function Records({ admin, today, version, toast, onAdd }: HoursProps & { onAdd: (o: { phone: string; name: string; site: string; date: string; in: string; out: string }) => void }) {
  const [period, setPeriod] = useState<Period>('this');
  const [own, setOwn] = useState({ from: move(today, -30), to: today });
  const [query, setQuery] = useState('');
  const [open, setOpen, close] = useOpen<RecordRow>();
  const { from, to } = rangeOf(period, today, own);
  const { data, error, mutate, isValidating } = useServer<RecordsData>(from <= to ? `/api/v2/records?from=${from}&to=${to}` : null);
  useEffect(() => { if (version) void mutate(); }, [version, mutate]);
  const rows = data?.rows.filter((r) => matches(query, r.name, r.location)) ?? [];
  const dates = [...new Set(rows.map((r) => r.date))];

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

      <div className="only-phone col-gap">
        {dates.map((d) => (
          <section key={d} className="col-gap" style={{ gap: 6 }}>
            <h2 className={`lab ${special(d, data!.holidays) ? 'fs' : ''}`}>{shortDay(d)}{data!.holidays[d] && <span>{data!.holidays[d]}</span>}</h2>
            <div className={`list ${special(d, data!.holidays) ? 'fs' : ''}`}>
              {rows.filter((r) => r.date === d).map((r) => (
                <button key={r.key} type="button" className="row" onClick={() => setOpen(r)}>
                  <span className="t"><b><bdi>{r.name}</bdi></b><small><bdi>{r.location}</bdi>{r.by && <>, by <bdi>{r.by}</bdi></>}</small></span>
                  {r.state === 'ok' || r.state === 'typed' ? <span className="n">{r.in}–{r.out}<small>{r.state === 'typed' ? 'Typed by guard' : hoursText(r.hours)}</small></span> : <RecordPill r={r} />}
                </button>
              ))}
            </div>
          </section>
        ))}
      </div>

      {rows.length > 0 && (
        <div className="only-wide list tb">
          <table>
            <thead><tr><th>Date</th><th>Guard</th><th>Site</th><th>Planned</th><th>Arrived</th><th>Left</th><th className="r">Hours</th><th>Recorded by</th><th><span className="vh">Change</span></th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.key} className={special(r.date, data!.holidays) ? 'fs' : ''}>
                  <td className="nw">{shortDay(r.date)}</td><td dir="auto"><b>{r.name}</b></td><td dir="auto">{r.location}</td><td className="nw">{r.start ? `${r.start}–${r.end}` : '–'}</td>
                  <td>{r.in || '–'}</td><td>{r.out || '–'}</td><td className="r">{r.hours ? r.hours.toFixed(2) : '–'}</td><td>{RecordPill({ r }) ?? (r.by ? <bdi>{r.by}</bdi> : 'Guard')}</td>
                  <td className="r"><button type="button" className="ic" aria-label={`Change ${r.name}, ${shortDay(r.date)}`} onClick={() => setOpen(r)}><Icon name="edit" /></button></td>
                </tr>
              ))}
            </tbody>
            <tfoot><tr><td colSpan={6}>{plural(rows.length, 'line')}</td><td className="r">{rows.filter((r) => r.state !== 'typed').reduce((s, r) => s + r.hours, 0).toFixed(2)}</td><td colSpan={2} /></tr></tfoot>
          </table>
        </div>
      )}
      {open && <RecordSheet r={open} admin={admin} onClose={close} onSaved={(text) => { close(); toast(text); void mutate(); }}
        onAdd={() => { close(); onAdd({ phone: open.phone, name: open.name, site: open.location, date: open.date, in: open.in, out: open.out }); }} />}
    </>
  );
}
