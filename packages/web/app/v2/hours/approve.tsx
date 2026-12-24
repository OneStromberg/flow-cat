'use client';

import { useEffect, useState } from 'react';
import { formatHM } from '@scourage/worklog-core/hours-text';
import { countQuery, describeCount } from '../../../lib/v2/count-options';
import type { PayData, PayPerson } from '../../../lib/v2/pay';
import type { RecordRow } from '../../../lib/v2/records';
import { byName, day, days, Offline, Pill, plural, post, Problem, shortDay, useOpen, useServer } from '../parts';
import { Icon, Sheet } from '../ui';
import { CountFields } from './count-fields';
import { RecordSheet } from './record-sheet';
import { StatePill, type HoursProps } from './records';

const nis = (n: number) => `₪${Math.round(n).toLocaleString('en-US')}`;
const monthName = (m: string) => new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${m}-15T00:00:00Z`));
const step = (m: string, n: number) => { const d = new Date(`${m}-15T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() + n); return d.toISOString().slice(0, 7); };

/** The month, in order: fix what is missing, approve, export. */
export function Approve({ admin, today, version, toast, count, setCount, onAdd }: HoursProps) {
  const [month, setMonth] = useState(today.slice(0, 7));
  const { data, error, mutate } = useServer<PayData>(`/api/v2/pay?month=${month}&${countQuery(count)}`);
  useEffect(() => { if (version) void mutate(); }, [version, mutate]);
  const [open, setOpen, close] = useOpen<RecordRow>();
  const [busy, setBusy] = useState(''), [problem, setProblem] = useState('');
  const [exported, setExported] = useState(''), [choose, setChoose] = useState(false);

  const people = [...(data?.people ?? [])].sort((a, b) => byName(a.name, b.name));
  const ready = people.filter((p) => p.state === 'ready');
  const left = (data?.fix.length ?? 0) + (data?.premium.length ?? 0);
  const hours = (pick: (p: PayPerson) => number) => formatHM(people.reduce((s, p) => s + Math.round(pick(p) * 60), 0) / 60);
  const both = data?.count.mode === 'both';
  const all = people.length > 0 && people.every((p) => p.state === 'approved');

  async function send(key: string, url: string, body: Record<string, unknown>, text: (r: Record<string, unknown>) => string) {
    setBusy(key); setProblem('');
    const r = await post(url, body);
    if (r.ok) { toast(text(r)); await mutate(); } else setProblem(r.error);
    setBusy('');
  }
  const record = (r: RecordRow, body: Record<string, unknown>, text: string) => send(r.key, '/api/v2/records', { id: r.id, instanceId: r.instanceId, phone: r.phone, ...body }, () => text);
  const status = (p: PayPerson) => p.state === 'fix' ? <Pill look="next">To fix</Pill> : p.state === 'approved' ? <Pill look="ok" icon="check">Approved</Pill> : <Pill>Ready</Pill>;

  return (
    <>
      <div className="monthbar">
        <button type="button" className="ic" aria-label="Previous month" onClick={() => setMonth(step(month, -1))}><span className="flip"><Icon name="chev" /></span></button>
        <b>{monthName(month)}<small>{data?.month === month && data.until ? days(data.from, data.until) : '\u00a0'}</small></b>
        <button type="button" className="ic" aria-label="Next month" disabled={month >= today.slice(0, 7)} onClick={() => setMonth(step(month, 1))}><Icon name="chev" /></button>
      </div>
      <Offline error={error} retry={() => void mutate()} />
      {!data ? !error && <p className="none" role="status">Loading…</p> : !data.until ? <p className="none">The month has just begun. There is nothing to approve yet.</p> : (
        <div className="cols">
          <div className="col">
            <div className="steps">
              <div className={left ? 'c' : 'd'}>{left ? `Fix ${left}` : 'Nothing to fix'}</div>
              <div className={all ? 'd' : left ? '' : 'c'}>{all ? 'Approved' : 'Approve'}</div>
              <div className={exported === month ? 'd' : all ? 'c' : ''}>{exported === month ? 'Exported' : 'Export'}</div>
            </div>
            <div className="tot"><div>{admin ? 'To pay' : 'Hours'}<b>{admin ? nis(people.reduce((s, p) => s + (p.money?.net ?? 0), 0)) : hours((p) => p.hours)}</b></div><span>{admin && `${hours((p) => p.hours)} hours`}{both && <><br />Planned {hours((p) => p.plan)}</>}</span></div>
            <div className="list"><button type="button" className="row" onClick={() => setChoose(true)}><span className="ic"><Icon name="gear" /></span><span className="t"><b>How hours are counted</b><small>{describeCount(data.count)}</small></span><Icon name="chev" /></button></div>
            {data.uncovered > 0 && <div className="line now"><Icon name="alert" /><span>Uncovered hours: {formatHM(data.uncovered)}. Planned, but nobody came. Not in the hours or the pay.</span></div>}
            <Problem text={problem} />
            {data.fix.map((r) => (
              <article key={r.key} className="q">
                <div className="h"><h3><bdi>{r.name}</bdi></h3><StatePill state={r.state} /></div>
                <p>{shortDay(r.date)}, <bdi>{r.location}</bdi>, <span className="nw">{r.start}–{r.end}</span>.{r.state === 'noOut' && ` Checked in at ${r.in}.`}</p>
                <div className="b">
                  {r.state === 'missing'
                    ? <button type="button" className="btn pri" disabled={!!busy} onClick={() => void record(r, { action: 'save', in: r.start, out: r.end }, `${r.name}: worked as planned.`)}>Worked as planned</button>
                    : <button type="button" className="btn pri" disabled={!!busy} onClick={() => void record(r, { action: 'endAsPlanned' }, `${r.name}: ended at ${r.end}.`)}>Ended at {r.end}</button>}
                  <button type="button" className="btn soft" disabled={!!busy} onClick={() => setOpen(r)}>Other times</button>
                  {r.state === 'missing' && <button type="button" className="btn out" disabled={!!busy} onClick={() => void record(r, { action: 'absent' }, `${r.name}: didn’t work.`)}>Didn’t work</button>}
                </div>
              </article>
            ))}
            {data.clashes.map((r) => (
              <article key={r.key} className="q">
                <div className="h"><h3><bdi>{r.name}</bdi></h3><StatePill state="typed" /></div>
                <p>{shortDay(r.date)}, <bdi>{r.location}</bdi>, <span className="nw">{r.in}–{r.out}</span>. {r.overlap > 0 ? `${formatHM(r.overlap)} overlaps another record and is counted once.` : 'There is also a record without a check-out at that time.'}</p>
                <div className="b"><button type="button" className="btn soft" onClick={() => setOpen(r)}>Open</button></div>
              </article>
            ))}
            {data.premium.map((p) => (
              <article key={p.site} className="q">
                <div className="h"><h3>Shabbat pay is off at <bdi>{p.site}</bdi></h3><Pill look="off">Shabbat</Pill></div>
                <p>{plural(p.visits, 'shift')} worked between Friday 16:00 and Sunday 04:00, {formatHM(p.hours)} hours, paid at the normal rate.</p>
                <div className="b">
                  <button type="button" className="btn pri" disabled={!!busy} onClick={() => void send(p.site, '/api/v2/pay', { action: 'normalRate', month, site: p.site }, (r) => `Normal rate kept for ${plural(Number(r.shifts), 'shift')}.`)}>Normal rate is right</button>
                  <a className="btn out" href={`/admin/places/${encodeURIComponent(p.site)}/edit`} target="_blank" rel="noreferrer">Set Shabbat pay</a>
                </div>
              </article>
            ))}
            {!all && people.length > 0 && <button type="button" className="btn pri" disabled={!ready.length || !!busy} onClick={() => void send('approve', '/api/v2/pay', { action: 'approve', month, phones: ready.map((p) => p.phone) }, (r) => `${plural(Number(r.approved), 'guard')} approved up to ${day(data.until)}.`)}>
              <Icon name="check" /><span>{ready.length ? `Approve ${plural(ready.length, 'guard')} with nothing to fix` : 'Fix the rest to approve'}</span></button>}
            {admin && people.length > 0 && <a className={`btn ${all ? 'pri' : 'out'}`} href={`/api/v2/pay?month=${month}&${countQuery(count)}&file=1`} download onClick={() => setExported(month)}><Icon name="down" /><span>Export payroll{all ? '' : ' (not all approved)'}</span></a>}
          </div>

          <div className="col">
            {!people.length && <p className="none">No hours in this month.</p>}
            {people.length > 0 && (
              <div className="list">
                {people.map((p) => (
                  <div key={p.phone} className="row">
                    <span className="t"><b><bdi>{p.name}</bdi></b><small>{formatHM(p.hours)} hours{both && `, planned ${formatHM(p.plan)}`}{p.premium > 0 && `, ${formatHM(p.premium)} on Shabbat or a holiday`}{!!p.money?.bonus && `, bonus ${nis(p.money.bonus)}`}{!!p.money?.penalty && `, penalty ${nis(p.money.penalty)}`}</small>{p.typed > 0 && <small><span className="hand">{formatHM(p.typed)} typed by hand</span></small>}</span>
                    {status(p)}{p.money && <span className="n">{nis(p.money.net)}</span>}
                  </div>
                ))}
              </div>
            )}
            {data.noHolidays.length > 0 && <p><small>There is no official holiday list for {data.noHolidays.join(', ')} in FlowCat, so its holidays are not counted by themselves.</small></p>}
            {admin && <a className="btn out" href="/admin/payroll" target="_blank" rel="noreferrer">Bonuses and penalties (current page)</a>}
          </div>
        </div>
      )}
      {open && <RecordSheet r={open} admin={admin} onClose={close} onSaved={(text) => { close(); toast(text); void mutate(); }}
        onAdd={() => { close(); onAdd({ phone: open.phone, name: open.name, site: open.location, date: open.date, in: open.in, out: open.out, replaces: open.entryId }); }} />}
      {choose && (
        <Sheet title="How hours are counted" onClose={() => setChoose(false)}>
          <CountFields value={count} onChange={setCount} />
          <p><small>{admin ? 'The report and both Excel files use the same choice, so the amounts always match.' : 'Everyone starts from the recorded times. This choice is only for your screen.'}</small></p>
          <button type="button" className="btn pri" onClick={() => setChoose(false)}>Done</button>
        </Sheet>
      )}
    </>
  );
}
