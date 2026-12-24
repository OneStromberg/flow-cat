'use client';

import { useState } from 'react';
import { formatHM } from '@scourage/worklog-core/hours-text';
import type { TeamData, TeamPerson, TeamSite } from '../../../lib/v2/team';
import { ManagerShell, type Me } from '../manager-shell';
import { byName, callTo, localPhone, matches, Offline, Pill, plural, Search, Seg, useOpen, useServer, useToast } from '../parts';
import { Icon } from '../ui';
import { PersonSheet } from './person-sheet';
import { SiteSheet } from './site-sheet';

type View = 'people' | 'sites' | 'archived';
type Open = { k: 'person'; phone: string; name: string; archived: boolean } | { k: 'site'; name: string };
const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => [...w][0]).join('');

function todayText(p: TeamPerson) {
  const t = p.today;
  if (p.invited) return 'Invited, not signed up yet';
  if (!t) return 'Free today';
  const at = <bdi>{t.location}</bdi>;
  switch (t.state) {
    case 'on': return <>On site at {at}</>;
    case 'late': return <>Late for {at}</>;
    case 'later': return <>{at} at {t.start}</>;
    case 'coming': return <>On the way to {at}</>;
    case 'overdue': return <>No check-out at {at}</>;
    case 'left': return <>Left {at} at {t.time}</>;
    case 'cant': case 'absent': return <>Couldn’t come today</>;
    case 'missed': return <>No record at {at}</>;
    default: return <>Finished today</>;
  }
}
const siteState = (s: TeamSite) => s.open ? <Pill look="next">Needs a guard</Pill> : s.late ? <Pill look="next" icon="clock">{s.late} late</Pill> : s.shifts ? <Pill look="ok" icon="check">Covered</Pill> : <Pill>No shifts today</Pill>;
const contact = (s: TeamSite) => (s.contactName || s.contactPhone ? <><bdi>{s.contactName}</bdi>{s.contactName && s.contactPhone && ', '}<bdi className="nw">{s.contactPhone}</bdi></> : null);

export function TeamClient({ me, first }: { me: Me; first: TeamData }) {
  const admin = me.role === 'Admin';
  const { data = first, error, mutate } = useServer<TeamData>('/api/v2/team', first);
  const [view, setView] = useState<View>('people'), [query, setQuery] = useState('');
  const [open, setOpen, close] = useOpen<Open>();
  const [toast, setToast] = useToast();
  const people = data.people.filter((p) => matches(query, p.name, p.phone, localPhone(p.phone))).sort((a, b) => byName(a.name, b.name));
  const sites = data.sites.filter((s) => matches(query, s.name, s.address, s.contactName)).sort((a, b) => byName(a.name, b.name));
  const archived = data.archived.filter((p) => matches(query, p.name, p.phone)).sort((a, b) => byName(a.name, b.name));
  const saved = (text: string) => { close(); setToast(text); void mutate(); };
  const site = open?.k === 'site' ? data.sites.find((s) => s.name === open.name) : undefined;

  return (
    <ManagerShell me={me} tab="team" sub={`${plural(data.people.length, 'person', 'people')}, ${plural(data.sites.length, 'site')}`}
      actions={<a className="btn soft" href="/admin/broadcast" target="_blank" rel="noreferrer"><Icon name="msg" /><span>Message</span></a>}>
      <Offline error={error} retry={() => void mutate()} />
      <div className="bar">
        <Seg label="Team" options={[['people', 'People'], ['sites', 'Sites'], ['archived', 'Archived']]} value={view} onChange={(v) => { setView(v); setQuery(''); }} />
        <Search label={view === 'sites' ? 'Search sites' : 'Search by name or phone'} value={query} onChange={setQuery} />
      </div>

      {view === 'people' && (!people.length ? <p className="none">Nobody found.</p> : (
        <>
          <div className="only-phone list">
            {people.map((p) => (
              <div key={p.phone} className="row">
                <button type="button" className="rb" onClick={() => setOpen({ k: 'person', phone: p.phone, name: p.name, archived: false })}><span className="av" aria-hidden="true">{initials(p.name)}</span><span className="t"><b><bdi>{p.name}</bdi></b><small>{todayText(p)}</small></span></button>
                <a className="ic" href={callTo(p.phone)} aria-label={`Call ${p.name}`}><Icon name="phone" /></a>
              </div>
            ))}
          </div>
          <div className="only-wide list tb"><table>
            <thead><tr><th>Name</th><th>Phone</th><th>Today</th><th className="r">This month</th><th><span className="vh">Call</span></th></tr></thead>
            <tbody>{people.map((p) => (
              <tr key={p.phone}><td dir="auto"><button type="button" className="lk" onClick={() => setOpen({ k: 'person', phone: p.phone, name: p.name, archived: false })}>{p.name}</button>{p.role !== 'worker' && <small>{p.role === 'admin' ? 'Admin' : 'Manager'}</small>}</td>
                <td className="nw">{localPhone(p.phone)}</td><td>{todayText(p)}</td><td className="r">{formatHM(p.hours)}</td><td className="r"><a className="ic" href={callTo(p.phone)} aria-label={`Call ${p.name}`}><Icon name="phone" /></a></td></tr>
            ))}</tbody>
          </table></div>
        </>
      ))}

      {view === 'sites' && (!sites.length ? <p className="none">No site found.</p> : (
        <>
          <div className="only-phone list">
            {sites.map((s) => (
              <button key={s.name} type="button" className="row" onClick={() => setOpen({ k: 'site', name: s.name })}>
                <span className="ic"><Icon name="site" /></span><span className="t"><b><bdi>{s.name}</bdi></b><small>{contact(s) ?? 'No contact yet'}</small><small className="pills">{siteState(s)}{!s.contactPhone && <Pill look="next" icon="phone">Add contact</Pill>}</small></span><Icon name="chev" />
              </button>
            ))}
          </div>
          <div className="only-wide list tb"><table>
            <thead><tr><th>Site</th><th>Address</th><th>Contact guards see</th><th className="r">Shifts today</th><th>Now</th></tr></thead>
            <tbody>{sites.map((s) => (
              <tr key={s.name}><td dir="auto"><button type="button" className="lk" onClick={() => setOpen({ k: 'site', name: s.name })}>{s.name}</button></td><td dir="auto">{s.address}</td><td>{contact(s) ?? <Pill look="next" icon="phone">Add contact</Pill>}</td><td className="r">{s.shifts}</td><td>{siteState(s)}</td></tr>
            ))}</tbody>
          </table></div>
        </>
      ))}

      {view === 'archived' && (!archived.length ? <p className="none">Nobody is archived.</p> : (
        <div className="list">{archived.map((p) => <button key={p.phone} type="button" className="row" onClick={() => setOpen({ k: 'person', phone: p.phone, name: p.name, archived: true })}><span className="av" aria-hidden="true">{initials(p.name)}</span><span className="t"><b><bdi>{p.name}</bdi></b><small>{localPhone(p.phone)}</small></span><Icon name="chev" /></button>)}</div>
      ))}

      <div className="foot-links">
        {view === 'sites' ? <a className="btn out" href="/admin/places/add" target="_blank" rel="noreferrer"><Icon name="plus" /><span>Add a site (current page)</span></a>
          : <a className="btn out" href="/admin/add" target="_blank" rel="noreferrer"><Icon name="plus" /><span>Add a person (current page)</span></a>}
      </div>

      {open?.k === 'person' && <PersonSheet phone={open.phone} name={open.name} hours={data.people.find((p) => p.phone === open.phone)?.hours} archived={open.archived} admin={admin} onClose={close} onSaved={saved} />}
      {site && <SiteSheet s={site} onClose={close} onSaved={saved} />}
      {toast}
    </ManagerShell>
  );
}
