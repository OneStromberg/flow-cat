'use client';

import { useEffect, useState } from 'react';
import { formatHM } from '@scourage/worklog-core/hours-text';
import type { TimeCell } from '../../../lib/v2/count';
import { countQuery } from '../../../lib/v2/count-options';
import { dayClass, LOOK_NAMES } from '../../../lib/v2/day-look';
import type { ReportData, ReportRow } from '../../../lib/v2/report';
import type { TeamData } from '../../../lib/v2/team';
import { byName, Chip, day, days, Offline, PickField, PickSheet, Seg, TextField, useOpen, useServer, weekDay } from '../parts';
import { Icon } from '../ui';
import { CountFields } from './count-fields';
import { Holidays } from './holidays';
import { move, type HoursProps } from './records';

const lastMonth = (today: string) => { const end = move(`${today.slice(0, 8)}01`, -1); return { from: `${end.slice(0, 8)}01`, to: end }; };

const Time = ({ t }: { t: TimeCell }) => (t.look === 'rounded' ? <mark title={`Recorded ${t.was}`}>{t.text}</mark> : t.look === 'off' ? <b className="dev">{t.text}</b> : <>{t.text}</>);
const Times = ({ r }: { r: ReportRow }) => (r.kind === 'open' || r.in.text === '–' ? <>–</> : <><Time t={r.in} />–{r.kind === 'noOut' ? '…' : <Time t={r.out} />}</>);

/** Hours to send to a client or check by hand, counted the same way as on Approve. */
export function Report({ today, version, toast, count, setCount }: HoursProps) {
  const team = useServer<TeamData>('/api/v2/team');
  const [by, setBy] = useState<'guard' | 'site'>('guard');
  const [guard, setGuard] = useState<{ id: string; name: string } | null>(null), [site, setSite] = useState('');
  const thisMonth = { from: `${today.slice(0, 8)}01`, to: today };
  const [period, setPeriod] = useState<'this' | 'last' | 'dates'>('this'), [own, setOwn] = useState(thisMonth);
  const { from, to } = period === 'this' ? thisMonth : period === 'last' ? lastMonth(today) : own;
  const [open, setOpen, close] = useOpen<'pick' | 'holidays'>();
  const people = team.data ? [...team.data.people].sort((a, b) => byName(a.name, b.name)) : [];
  useEffect(() => { if (!guard && people[0]) setGuard({ id: people[0].phone, name: people[0].name }); if (!site && team.data?.sites[0]) setSite([...team.data.sites].sort((a, b) => byName(a.name, b.name))[0].name); });

  const who = by === 'guard' ? guard && `phone=${encodeURIComponent(guard.id)}` : site && `site=${encodeURIComponent(site)}`;
  const url = who && from <= to ? `/api/v2/report?${who}&from=${from}&to=${to}&${countQuery(count)}` : null;
  const { data, error, mutate } = useServer<ReportData>(url);
  useEffect(() => { if (version) void mutate(); }, [version, mutate]);
  // The table follows what the server answered, so while a new choice loads the old numbers keep their old headings.
  const planned = data?.count.mode !== 'actual', actual = data?.count.mode !== 'planned', round = data?.count.round ?? 0;
  const has = (f: (r: ReportRow) => boolean) => !!data?.rows.some(f);

  return (
    <div className="cols">
      <div className="col">
        <Seg label="Report by" options={[['guard', 'By guard'], ['site', 'By site']]} value={by} onChange={setBy} />
        <PickField label={by === 'guard' ? 'Guard' : 'Site'} value={by === 'guard' ? guard?.name ?? '' : site} onClick={() => setOpen('pick')} />
        <div className="opts" role="group" aria-label="Period">
          <Chip on={period === 'this'} onClick={() => setPeriod('this')}>This month</Chip><Chip on={period === 'last'} onClick={() => setPeriod('last')}>Last month</Chip><Chip on={period === 'dates'} onClick={() => setPeriod('dates')}>Dates</Chip>
        </div>
        {period === 'dates' && <div className="pair"><TextField label="From" type="date" max={own.to} value={own.from} onChange={(v) => v && setOwn({ ...own, from: v })} /><TextField label="To" type="date" min={own.from} max={today} value={own.to} onChange={(v) => v && setOwn({ ...own, to: v })} /></div>}
        <CountFields value={count} onChange={setCount} />
        <button type="button" className="btn soft" onClick={() => setOpen('holidays')}><Icon name="cal" /><span>Holidays and special days</span></button>
      </div>

      <div className="col">
        <Offline error={error} retry={() => void mutate()} />
        {!data && !error && <p className="none" role="status">Loading…</p>}
        {data && !data.rows.length && <p className="none">No finished shifts in {days(from, to)}.</p>}
        {!!data?.rows.length && (
          <div className="list tb">
            <table>
              <thead><tr><th>Day</th><th className="only-wide-cell">{data.by === 'guard' ? 'Site' : 'Guard'}</th>{planned && <th>Planned</th>}{actual && <th>Actual</th>}<th className="r">Hours</th></tr></thead>
              <tbody>
                {data.rows.map((r) => (
                  <tr key={r.key} className={`${dayClass(r.look)} ${r.kind === 'open' ? 'unc' : ''}`}>
                    <td><span className="nw">{weekDay(r.date)} {Number(r.date.slice(8))}</span>{data.by === 'site' && r.name && <small className="only-phone-cell"><bdi>{r.name}</bdi></small>}{r.mark && <small>{r.mark}</small>}</td>
                    <td dir="auto" className="only-wide-cell">{data.by === 'guard' ? r.site : r.name || '–'}</td>
                    {planned && <td><span className="nw">{r.planned}</span>{!actual && r.note && <small>{r.note}</small>}</td>}
                    {actual && <td><span className="nw"><Times r={r} /></span>{r.note && <small>{r.note}</small>}</td>}
                    <td className="r">{r.kind === 'open' || r.kind === 'noOut' ? '–' : r.kind === 'typed' ? <span className="hand">{formatHM(r.hours)}</span> : formatHM(r.hours)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr><td>Total</td><td className="only-wide-cell" />{planned && <td>{actual && formatHM(data.plan)}</td>}{actual && <td />}<td className="r">{formatHM(data.total)}</td></tr>
                {data.uncovered > 0 && <tr className="unc"><td colSpan={2}>Uncovered hours</td>{actual && <td />}<td className="only-wide-cell" /><td className="r">{formatHM(data.uncovered)}</td></tr>}
              </tfoot>
            </table>
          </div>
        )}
        {!!data?.rows.length && (
          <div className="key">
            {LOOK_NAMES.filter(([look]) => has((r) => r.look === look)).map(([look, name]) => <span key={look}><i className={`dc ${look}`} />{name}</span>)}
            {actual && round > 0 && <><span><i className="kb" />Rounded to the plan</span><span><i className="ka" />More than {round} min from the plan, kept as recorded</span></>}
            {has((r) => r.kind === 'open') && <span><i className="kr" />Nobody came, not in the total</span>}
            {has((r) => r.kind === 'typed') && <span><i className="kt" />Typed by hand</span>}
          </div>
        )}
        {!!data?.noHolidays.length && <p><small>There is no official holiday list for {data.noHolidays.join(', ')} in FlowCat, so its holidays are not marked or counted by themselves.</small></p>}
        {url && !!data?.rows.length && <a className="btn soft" href={`${url}&file=1`} download><Icon name="down" /><span>Download Excel, {day(from)} – {day(to)}</span></a>}
        <a className="btn out" href="/admin/reports" target="_blank" rel="noreferrer">All other reports (current page)</a>
      </div>

      {open === 'pick' && by === 'guard' && <PickSheet title="Choose a guard" onClose={close} onPick={(o) => { setGuard(o); close(); }} options={team.data ? people.map((p) => ({ id: p.phone, name: p.name })).concat(team.data.archived.map((p) => ({ id: p.phone, name: p.name, note: 'Archived' }))) : null} />}
      {open === 'pick' && by === 'site' && <PickSheet title="Choose a site" onClose={close} onPick={(o) => { setSite(o.id); close(); }} options={team.data?.sites.map((s) => ({ id: s.name, name: s.name })).sort((a, b) => byName(a.name, b.name)) ?? null} />}
      {open === 'holidays' && <Holidays today={today} onClose={() => { close(); void mutate(); }} toast={toast} />}
    </div>
  );
}
