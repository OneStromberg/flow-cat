'use client';

import { useEffect, useState } from 'react';
import type { ReportData, ReportMode, TimeCell } from '../../../lib/v2/report';
import type { TeamData } from '../../../lib/v2/team';
import { byName, Chip, day, days, Group, Offline, PickField, PickSheet, Seg, TextField, useOpen, useServer, weekDay } from '../parts';
import { Icon } from '../ui';
import { Holidays } from './holidays';
import { move, type HoursProps } from './records';

const ROUNDS = [0, 5, 10, 15, 30];
const lastMonth = (today: string) => { const end = move(`${today.slice(0, 8)}01`, -1); return { from: `${end.slice(0, 8)}01`, to: end }; };

const Time = ({ t }: { t: TimeCell }) => (t.look === 'rounded' ? <mark title={`Recorded ${t.was}`}>{t.text}</mark> : t.look === 'off' ? <b className="dev">{t.text}</b> : <>{t.text}</>);

/** Hours to send to a client or check by hand. A view only: payroll never changes here. */
export function Report({ today, version, toast }: HoursProps) {
  const team = useServer<TeamData>('/api/v2/team');
  const [by, setBy] = useState<'guard' | 'site'>('guard');
  const [guard, setGuard] = useState<{ id: string; name: string } | null>(null), [site, setSite] = useState('');
  const thisMonth = { from: `${today.slice(0, 8)}01`, to: today };
  const [period, setPeriod] = useState<'this' | 'last' | 'dates'>('this'), [own, setOwn] = useState(thisMonth);
  const { from, to } = period === 'this' ? thisMonth : period === 'last' ? lastMonth(today) : own;
  const [mode, setMode] = useState<ReportMode>('both'), [round, setRound] = useState(10);
  const [open, setOpen, close] = useOpen<'pick' | 'holidays'>();
  const people = team.data ? [...team.data.people].sort((a, b) => byName(a.name, b.name)) : [];
  useEffect(() => { if (!guard && people[0]) setGuard({ id: people[0].phone, name: people[0].name }); if (!site && team.data?.sites[0]) setSite([...team.data.sites].sort((a, b) => byName(a.name, b.name))[0].name); });

  const who = by === 'guard' ? guard && `phone=${encodeURIComponent(guard.id)}` : site && `site=${encodeURIComponent(site)}`;
  const url = who && from <= to ? `/api/v2/report?${who}&from=${from}&to=${to}&mode=${mode}&round=${mode === 'planned' ? 0 : round}` : null;
  const { data, error, mutate } = useServer<ReportData>(url);
  useEffect(() => { if (version) void mutate(); }, [version, mutate]);
  const planned = mode !== 'actual', actual = mode !== 'planned';

  return (
    <div className="cols">
      <div className="col">
        <Seg label="Report by" options={[['guard', 'By guard'], ['site', 'By site']]} value={by} onChange={setBy} />
        <PickField label={by === 'guard' ? 'Guard' : 'Site'} value={by === 'guard' ? guard?.name ?? '' : site} onClick={() => setOpen('pick')} />
        <div className="opts" role="group" aria-label="Period">
          <Chip on={period === 'this'} onClick={() => setPeriod('this')}>This month</Chip><Chip on={period === 'last'} onClick={() => setPeriod('last')}>Last month</Chip><Chip on={period === 'dates'} onClick={() => setPeriod('dates')}>Dates</Chip>
        </div>
        {period === 'dates' && <div className="pair"><TextField label="From" type="date" max={own.to} value={own.from} onChange={(v) => v && setOwn({ ...own, from: v })} /><TextField label="To" type="date" min={own.from} max={today} value={own.to} onChange={(v) => v && setOwn({ ...own, to: v })} /></div>}
        <Group title="Times"><Seg label="Times" options={[['actual', 'Actual'], ['planned', 'Planned'], ['both', 'Both']]} value={mode} onChange={setMode} /></Group>
        {actual && <Group title="Round to the plan, up to how many minutes?"><div className="opts five">{ROUNDS.map((n) => <Chip key={n} on={n === round} onClick={() => setRound(n)}>{n || 'Off'}</Chip>)}</div></Group>}
        <div className="key">
          {actual && round > 0 && <><span><i className="kb" />Rounded to the plan</span><span><i className="ka" />More than {round} min off, kept as recorded</span></>}
          <span><i className="kv" />Friday, Saturday, holiday</span>
        </div>
        <button type="button" className="btn soft" onClick={() => setOpen('holidays')}><Icon name="cal" /><span>Holiday list</span></button>
      </div>

      <div className="col">
        <Offline error={error} retry={() => void mutate()} />
        {!data && !error && <p className="none" role="status">Loading…</p>}
        {data && !data.rows.length && <p className="none">No finished shifts in {days(from, to)}.</p>}
        {!!data?.rows.length && (
          <div className="list tb">
            <table>
              <thead><tr><th>Day</th><th className="only-wide-cell">{by === 'guard' ? 'Site' : 'Guard'}</th>{planned && <th>Planned</th>}{actual && <th>Actual</th>}<th className="r">Hours</th></tr></thead>
              <tbody>
                {data.rows.map((r) => (
                  <tr key={r.key} className={r.special ? 'fs' : ''}>
                    <td className="nw">{weekDay(r.date)} {Number(r.date.slice(8))}{by === 'site' && <small className="only-phone-cell"><bdi>{r.name}</bdi></small>}{r.holiday && <small>{r.holiday}</small>}</td>
                    <td dir="auto" className="only-wide-cell">{by === 'guard' ? r.site : r.name}</td>
                    {planned && <td className="nw">{r.planned}</td>}
                    {actual && <td className="nw">{r.note && r.out.text === '–' ? <span className="dev">{r.note}</span> : <><Time t={r.in} />–<Time t={r.out} /></>}</td>}
                    <td className="r">{r.hours.toFixed(2)}{!actual && r.note && <small>{r.note}</small>}{actual && r.note === 'Hours typed by a manager' && <small>Typed by a manager</small>}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot><tr><td colSpan={1}>Total</td><td className="only-wide-cell" />{planned && <td />}{actual && <td />}<td className="r">{data.total.toFixed(2)}</td></tr></tfoot>
            </table>
          </div>
        )}
        <p><small>This view does not change payroll. Hours count from the planned start.{!!data?.payRounding.length && ` Pay already rounds here: ${data.payRounding.join(', ')}.`}</small></p>
        {url && !!data?.rows.length && <a className="btn soft" href={`${url}&file=1`} download><Icon name="down" /><span>Download Excel, {day(from)} – {day(to)}</span></a>}
        <a className="btn out" href="/admin/reports" target="_blank" rel="noreferrer">All other reports (current page)</a>
      </div>

      {open === 'pick' && by === 'guard' && <PickSheet title="Choose a guard" onClose={close} onPick={(o) => { setGuard(o); close(); }} options={team.data ? people.map((p) => ({ id: p.phone, name: p.name })).concat(team.data.archived.map((p) => ({ id: p.phone, name: p.name, note: 'Archived' }))) : null} />}
      {open === 'pick' && by === 'site' && <PickSheet title="Choose a site" onClose={close} onPick={(o) => { setSite(o.id); close(); }} options={team.data?.sites.map((s) => ({ id: s.name, name: s.name })).sort((a, b) => byName(a.name, b.name)) ?? null} />}
      {open === 'holidays' && <Holidays today={today} onClose={() => { close(); void mutate(); }} toast={toast} />}
    </div>
  );
}
