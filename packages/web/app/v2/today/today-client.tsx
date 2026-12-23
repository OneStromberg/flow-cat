'use client';

import { useCallback, useEffect, useState, type ReactNode } from 'react';
import Link from 'next/link';
import useSWR from 'swr';
import type { QueueItem, Slot, TodayData } from '../../../lib/v2/today';
import { swrFetcher, UnauthorizedError } from '../../../lib/swr-fetcher';
import { Cat, Icon, Sheet, telHref, type IconName } from '../ui';
import { CoverSheet, type CoverFor } from './cover-sheet';

export type Data = TodayData & { testMode: boolean };
/** Managers' screens are in English for now, like the current admin pages. */
const TABS: Array<[string, IconName, string]> = [['/v2/today', 'today', 'Today'], ['/admin/shifts', 'cal', 'Schedule'], ['/admin', 'team', 'Team'], ['/admin/attendance', 'wallet', 'Hours']];
const WAIT_MINS = 15;
const WAIT_KEY = 'v2-wait';

const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => [...w][0]).join('');
const day = (iso: string, o: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short' }) => new Intl.DateTimeFormat('en-GB', { ...o, timeZone: 'UTC' }).format(new Date(`${iso}T12:00:00Z`));
const days = (from: string, to: string) => (from === to ? day(from) : from.slice(0, 7) === to.slice(0, 7) ? `${Number(from.slice(8))}–${day(to)}` : `${day(from)} – ${day(to)}`);
const lateText = (mins: number) => (mins < 60 ? `${mins} min late` : `${Math.floor(mins / 60)} h ${mins % 60} min late`);
const callTo = (phone: string) => telHref(`+${phone.replace(/\D/g, '')}`);

const Pill = ({ look = '', icon, children }: { look?: string; icon?: IconName; children: ReactNode }) => <span className={`pill ${look}`}>{icon && <Icon name={icon} />}{children}</span>;

function StatePill({ slot }: { slot: Slot }) {
  switch (slot.state) {
    case 'on': return <Pill look="ok" icon="check">In {slot.time}</Pill>;
    case 'late': return <Pill look={slot.mins > 15 ? 'now' : 'next'} icon="clock">{lateText(slot.mins)}</Pill>;
    case 'open': return <Pill look="next" icon="user">Needs a guard</Pill>;
    case 'coming': return <Pill look="next">On the way</Pill>;
    case 'overdue': return <Pill look="next" icon="alert">No check-out</Pill>;
    default: return <Pill>Starts {slot.start}</Pill>;
  }
}

/** "Wait 15 min" hides a late guard for a while, on this phone only. */
function useWait(): [Record<string, number>, (key: string, until: number | null) => void] {
  const [wait, setWait] = useState<Record<string, number>>({});
  useEffect(() => { try { setWait(JSON.parse(localStorage.getItem(WAIT_KEY) ?? '{}')); } catch { /* start empty */ } }, []);
  const set = useCallback((key: string, until: number | null) => setWait((old) => {
    const next = Object.fromEntries(Object.entries(old).filter(([k, t]) => k !== key && t > Date.now()));
    if (until) next[key] = until;
    try { localStorage.setItem(WAIT_KEY, JSON.stringify(next)); } catch { /* works for this visit only */ }
    return next;
  }), []);
  return [wait, set];
}

export function TodayClient({ name, role, first }: { name: string; role: string; first: Data }) {
  const { data = first, error, mutate } = useSWR<Data>('/api/v2/today', swrFetcher, {
    fallbackData: first,
    refreshInterval: 60_000,
    onError: (e) => { if (e instanceof UnauthorizedError) window.location.href = '/login'; },
  });
  const [cover, setCover] = useState<CoverFor | null>(null);
  const [account, setAccount] = useState(false);
  const [toast, setToast] = useState('');
  const [saving, setSaving] = useState('');
  const [wait, setWait] = useWait();
  useEffect(() => {
    if (!toast) return;
    const id = setTimeout(() => setToast(''), 5000);
    return () => clearTimeout(id);
  }, [toast]);

  async function decide(q: Extract<QueueItem, { kind: 'leave' }>, status: 'approved' | 'denied') {
    setSaving(q.id);
    try {
      const res = await fetch('/api/v2/leave', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'setStatus', id: q.id, status }) });
      const body = await res.json().catch(() => ({})) as { message?: string; error?: string };
      if (body.error === 'phone leave') { setToast('This request came by phone. Deciding it sends messages to guards, so in test mode decide it in the current FlowCat, under Leave.'); return setSaving(''); }
      if (!res.ok) throw new Error(String(res.status));
      // Leave asked for by phone also frees the shifts (the server answers with a message); other leave does not.
      setToast(status === 'denied' ? 'Declined.' : body.message ? 'Approved. The shifts on those days are free now.'
        : q.shifts ? `Approved. ${q.person.name} is still on ${q.shifts} shift${q.shifts > 1 ? 's' : ''} on those days.` : 'Approved.');
      await mutate();
    } catch { setToast('Not saved. Check the connection and try again.'); }
    setSaving('');
  }

  const now = Date.now();
  const waiting = (q: QueueItem) => q.kind === 'late' && (wait[q.slot.key] ?? 0) > now;
  const queue = data.queue.filter((q) => !waiting(q));
  const onHold = data.queue.filter(waiting) as Extract<QueueItem, { kind: 'late' }>[];

  const card = (q: QueueItem) => {
    if (q.kind === 'leave') {
      return (
        <Card key={q.id} title={<><bdi>{q.person.name}</bdi> asks for {days(q.from, q.to)}</>} pill={<Pill look="off">Leave</Pill>}
          text={<>{q.reason && <><bdi>{q.reason}</bdi>. </>}{`${q.shifts || 'No'} shift${q.shifts === 1 ? '' : 's'} on ${q.from === q.to ? 'that day' : 'those days'}.`}</>}>
          <button type="button" className="btn pri" disabled={saving === q.id} onClick={() => void decide(q, 'approved')}>Approve</button>
          <button type="button" className="btn out" disabled={saving === q.id} onClick={() => void decide(q, 'denied')}>Decline</button>
        </Card>
      );
    }
    const s = q.slot;
    const place = <><bdi>{s.location}</bdi>, <span className="nw">{s.start}–{s.end}</span></>;
    const call = (phone: string, look: string) => <a className={`btn ${look}`} href={callTo(phone)}><Icon name="phone" /><span>Call</span></a>;
    if (q.kind === 'overdue') {
      return (
        <Card key={s.key} title={<><bdi>{s.person!.name}</bdi> hasn’t checked out</>} pill={<Pill look="next" icon="alert">Ended {s.end}</Pill>} text={<>{place}. Checked in at {s.time}.</>}>
          {call(s.person!.phone, 'pri')}
          <Link className="btn out" href="/admin/attendance">Fix the hours</Link>
        </Card>
      );
    }
    const findCover = (label: string, look: string, replace: Slot | null) => (
      <button type="button" className={`btn ${look}`} onClick={() => setCover({ slot: s, replace: replace?.person ?? null, stays: replace?.state === 'left' })}>
        <Icon name={replace ? 'swap' : 'user'} /><span>{q.asked ? 'Ask more' : label}</span>
      </button>
    );
    const asked = q.asked && <p>Offered to guards. The first yes gets the shift.</p>;
    if (q.kind === 'late') {
      return (
        <Card key={s.key} title={<bdi>{s.person!.name}</bdi>} pill={<StatePill slot={s} />} text={<>{place}. Not checked in.</>} extra={<>{q.said && <div className="say"><Icon name="phone" /><span>Called at {q.said.time}: <bdi>“{q.said.text}”</bdi></span></div>}{asked}</>}>
          {call(s.person!.phone, 'pri')}
          {findCover('Find cover', 'soft', s)}
          <button type="button" className="btn out" onClick={() => { setWait(s.key, Date.now() + WAIT_MINS * 60_000); setToast(`${s.person!.name} comes back here in ${WAIT_MINS} minutes if there is still no check-in.`); }}>Wait {WAIT_MINS} min</button>
        </Card>
      );
    }
    const gone = q.because;
    const when = q.urgent ? 'Now' : s.date !== data.today ? 'Tomorrow' : s.start >= '18:00' ? 'Tonight' : 'Today';
    return (
      <Card key={s.key} title={<><bdi>{s.location}</bdi> needs a guard</>} pill={<Pill look={q.urgent ? 'now' : 'next'} icon={q.urgent ? 'alert' : undefined}>{when}</Pill>}
        text={<><span className="nw">{s.start}–{s.end}</span>. {gone ? <><bdi>{gone.person!.name}</bdi> {gone.state === 'left' ? `left at ${gone.time}` : 'can’t come'}.</> : 'Nobody is assigned.'}</>} extra={asked}>
        {findCover(gone ? 'Find cover' : 'Find a guard', 'pri', gone)}
        {gone && call(gone.person!.phone, 'out')}
      </Card>
    );
  };

  return (
    <div className="mgr" lang="en">
      <main className="main">
        <div className="head">
          <div><h1>Today</h1><p>{day(data.today, { weekday: 'long', day: 'numeric', month: 'short' })}, {data.clock}</p></div>
          <button type="button" className="av" onClick={() => setAccount(true)} aria-label={`${name}: account`}>{initials(name)}</button>
        </div>
        {error && <div className="line now" role="alert" style={{ marginBottom: 12 }}><Icon name="alert" /><span>Not updated since {data.clock}. Check the connection.</span><button type="button" className="lk" onClick={() => void mutate()}>Try again</button></div>}
        <div className="cols">
          <div className="col">
            {queue.length > 0 && <h2 className="lab">Needs you <span>{queue.length} to decide</span></h2>}
            {queue.map(card)}
            {onHold.map((q) => (
              <div key={q.slot.key} className="wait"><span>Waiting for <bdi>{q.slot.person!.name}</bdi>, {lateText(q.slot.mins)}</span><button type="button" className="lk" onClick={() => setWait(q.slot.key, null)}>Show now</button></div>
            ))}
            {!queue.length && !onHold.length && <div className="clear"><Cat mood="rest" fill="var(--ok)" eye="#fff" /><span>Every shift is covered. Nothing needs you.</span></div>}
          </div>
          <div className="col">
            <Live data={data} />
            {data.sites.length > 0 && <h2 className="lab">Sites</h2>}
            {data.sites.length > 0 && (
              <div className="list">
                {data.sites.map((s) => (
                  <div key={s.name} className="row"><div className="t">
                    <b><bdi>{s.name}</bdi></b>
                    {s.slots.map((x) => (
                      <div key={x.key} className="slot"><span className="t"><bdi>{x.person?.name ?? `${x.start}–${x.end}`}</bdi></span><StatePill slot={x} />
                        {x.person && <a className="ic" href={callTo(x.person.phone)} aria-label={`Call ${x.person.name}`}><Icon name="phone" /></a>}
                        {!x.person && <button type="button" className="ic" onClick={() => setCover({ slot: x, replace: null, stays: false })} aria-label={`Find a guard for ${x.location}`}><Icon name="user" /></button>}
                      </div>
                    ))}
                  </div></div>
                ))}
              </div>
            )}
          </div>
        </div>
      </main>

      <div className="rail">
        <div className="rail-top"><Cat fill="var(--brand)" eye="#fff" />FlowCat</div>
        <nav className="tabs" aria-label="Main">{TABS.map(([href, icon, label]) => <Link key={href} href={href} aria-current={href === '/v2/today' ? 'page' : undefined}><span><Icon name={icon} /></span>{label}</Link>)}</nav>
        <button type="button" className="rail-me" onClick={() => setAccount(true)}><span className="av">{initials(name)}</span><span><b><bdi>{name}</bdi></b><small>{role}</small></span></button>
      </div>

      {account && (
        <Sheet title={<bdi>{name}</bdi>} onClose={() => setAccount(false)}>
          {data.testMode && <p className="held">Test mode: messages from the new design reach testers only. Everything else you do here is real.</p>}
          <div className="list">
            <Link className="row" href="/v2/shift"><span className="ic"><Icon name="clock" /></span><span className="t"><b>My own shifts</b><small>The guard’s view</small></span><Icon name="chev" /></Link>
            <Link className="row" href="/admin"><span className="ic"><Icon name="swap" /></span><span className="t"><b>Current FlowCat</b><small>Notifications and settings are still there</small></span><Icon name="chev" /></Link>
          </div>
          <button type="button" className="btn out" onClick={() => setAccount(false)}>Close</button>
        </Sheet>
      )}
      {cover && <CoverSheet want={cover} testMode={data.testMode} onClose={() => { setCover(null); void mutate(); }} />}
      {toast && <div className="toast" role="status">{toast}</div>}
    </div>
  );
}

function Card({ title, pill, text, extra, children }: { title: ReactNode; pill: ReactNode; text: ReactNode; extra?: ReactNode; children: ReactNode }) {
  return <article className="q"><div className="h"><h3>{title}</h3>{pill}</div><p>{text}</p>{extra}<div className="b">{children}</div></article>;
}

function Live({ data }: { data: Data }) {
  const red = data.queue.some((q) => q.kind === 'open' && q.urgent) ? 'var(--now)' : 'var(--next-ink)';
  const lateRed = data.queue.some((q) => q.kind === 'late' && q.urgent) ? 'var(--now)' : 'var(--next)';
  const cells: Array<[string, number, string]> = [['On site', data.counts.on, 'var(--ok)'], ['Late', data.counts.late, lateRed], ['No guard', data.counts.open, red], ['Later', data.counts.later, 'var(--edge)']];
  return (
    <section className="live" aria-label="Right now">
      <div className="seg" aria-hidden="true">{cells.map(([label, n, color]) => n > 0 && <i key={label} style={{ flexGrow: n, background: color }} />)}</div>
      <div className="cnt">{cells.map(([label, n, color]) => <div key={label}><b>{n}</b><span style={{ ['--c' as string]: color }}>{label}</span></div>)}</div>
    </section>
  );
}
