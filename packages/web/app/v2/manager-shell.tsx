'use client';

import { useState, type ReactNode } from 'react';
import Link from 'next/link';
import { NotificationsOptin } from '../components/notifications-optin';
import { Cat, Icon, LogOut, Sheet, type IconName } from './ui';

export interface Me { name: string; role: string; testMode: boolean }
type Tab = 'today' | 'schedule' | 'team' | 'hours';
/** Managers' screens are in English for now, like the current admin pages. */
const TABS: Array<[Tab, IconName, string]> = [['today', 'today', 'Today'], ['schedule', 'cal', 'Schedule'], ['team', 'team', 'Team'], ['hours', 'wallet', 'Hours']];
const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => [...w][0]).join('');

/** The frame of every manager page: title, tabs (a side bar on a computer) and the account panel. */
export function ManagerShell({ me, tab, sub, actions, children }: { me: Me; tab: Tab; sub?: ReactNode; actions?: ReactNode; children: ReactNode }) {
  const [account, setAccount] = useState(false);
  return (
    <div className="mgr" lang="en">
      <main className="main">
        <div className="head">
          <div><h1>{TABS.find(([id]) => id === tab)![2]}</h1>{sub && <p>{sub}</p>}</div>
          {actions && <div className="hb">{actions}</div>}
          <button type="button" className="av" onClick={() => setAccount(true)} aria-label={`${me.name}: account`}>{initials(me.name)}</button>
        </div>
        {children}
      </main>

      <div className="rail">
        <div className="rail-top"><Cat fill="var(--brand)" eye="#fff" />FlowCat</div>
        <nav className="tabs" aria-label="Main">{TABS.map(([id, icon, label]) => <Link key={id} href={`/v2/${id}`} aria-current={id === tab ? 'page' : undefined}><span><Icon name={icon} /></span>{label}</Link>)}</nav>
        <button type="button" className="rail-me" onClick={() => setAccount(true)}><span className="av">{initials(me.name)}</span><span><b><bdi>{me.name}</bdi></b><small>{me.role}</small></span></button>
      </div>

      {account && (
        <Sheet title={<bdi>{me.name}</bdi>} onClose={() => setAccount(false)}>
          {me.testMode && <p className="held">Test mode: messages from the new design reach testers only. Everything else you do here is real.</p>}
          <div className="list">
            <Link className="row" href="/v2/shift"><span className="ic"><Icon name="clock" /></span><span className="t"><b>My own shifts</b><small>The guard’s view</small></span><Icon name="chev" /></Link>
            <a className="row" href="/admin" target="_blank" rel="noreferrer"><span className="ic"><Icon name="swap" /></span><span className="t"><b>Current FlowCat</b><small>Opens in a new tab. Settings are there.</small></span><Icon name="chev" /></a>
          </div>
          <NotificationsOptin lang="en" showTest />
          <LogOut label="Log out" />
          <button type="button" className="btn soft" onClick={() => setAccount(false)}>Close</button>
        </Sheet>
      )}
    </div>
  );
}
