'use client';

import { useCallback, useEffect, useState, type ReactNode } from 'react';
import Link from 'next/link';
import type { Person, QueueItem, TodayData, Slot } from '../../../lib/v2/today';
import { ManagerShell, type Me } from '../manager-shell';
import { callTo, days, lateText, longDay, Offline, Pill, post, StatePill, useServer, useToast } from '../parts';
import { Cat, Icon } from '../ui';
import { CoverSheet, type CoverFor } from './cover-sheet';

const WAIT_MINS = 15;
const WAIT_KEY = 'v2-wait';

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

export function TodayClient({ me, first }: { me: Me; first: TodayData }) {
  const { data = first, error, mutate } = useServer<TodayData>('/api/v2/today', first);
  useEffect(() => { const id = setInterval(() => { if (document.visibilityState === 'visible') void mutate(); }, 60_000); return () => clearInterval(id); }, [mutate]);
  const [cover, setCover] = useState<CoverFor | null>(null);
  const [toast, setToast] = useToast();
  const [saving, setSaving] = useState('');
  const [wait, setWait] = useWait();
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

  async function checkInFor(id: string, instanceId: string, p: Person) {
    setSaving(id);
    const r = await post('/api/v2/checkin-for', { instanceId, phone: p.phone });
    setToast(r.ok ? `${p.name} is checked in. The record has your name.` : r.error);
    await mutate();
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
    if (q.kind === 'help') {
      const why = q.why === 'noshift' ? 'Is at work, but has no shift today.'
        : q.why === 'zone' ? `The phone shows ${q.meters ? `${q.meters} m from the site` : 'another place'}.`
          : q.why === 'denied' ? 'The app is not allowed to see the location.' : q.why === 'nosignal' ? 'The phone has no location signal.' : 'The check-in did not work.';
      return (
        <Card key={q.id} title={<><bdi>{q.person.name}</bdi>{q.slot ? ' can’t check in' : ' needs a shift'}</>} pill={<Pill look="now" icon="alert">Now</Pill>}
          text={<>{q.slot && <><bdi>{q.slot.location}</bdi>, <span className="nw">{q.slot.start}–{q.slot.end}</span>. </>}{why} Asked at {q.time}.</>}>
          {q.slot && <button type="button" className="btn pri" disabled={saving === q.id} onClick={() => void checkInFor(q.id, q.slot!.instanceId, q.person)}>Check in for them</button>}
          <a className={`btn ${q.slot ? 'out' : 'pri'}`} href={callTo(q.person.phone)}><Icon name="phone" /><span>Call</span></a>
          {!q.slot && <Link className="btn out" href="/v2/schedule">Open schedule</Link>}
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
          <a className="btn out" href="/admin/attendance" target="_blank" rel="noreferrer">Fix the hours</a>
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
        <Card key={s.key} title={<bdi>{s.person!.name}</bdi>} pill={<StatePill slot={s} />} text={<>{place}. Not checked in.</>} extra={<>{q.said && <div className="say"><Icon name={q.said.call ? 'phone' : 'msg'} /><span>{q.said.call ? <>Called at {q.said.time}: <bdi>“{q.said.text}”</bdi></> : `Wrote at ${q.said.time}: ${Number(q.said.text) >= 60 ? 'an hour or more' : `${q.said.text} min`} late.`}</span></div>}{asked}</>}>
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
    <ManagerShell me={me} tab="today" sub={<>{longDay(data.today)}, {data.clock}</>}>
      <Offline error={error} retry={() => void mutate()} />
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
      {cover && <CoverSheet want={cover} testMode={me.testMode} onClose={() => { setCover(null); void mutate(); }} />}
      {toast}
    </ManagerShell>
  );
}

function Card({ title, pill, text, extra, children }: { title: ReactNode; pill: ReactNode; text: ReactNode; extra?: ReactNode; children: ReactNode }) {
  return <article className="q"><div className="h"><h3>{title}</h3>{pill}</div><p>{text}</p>{extra}<div className="b">{children}</div></article>;
}

function Live({ data }: { data: TodayData }) {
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
