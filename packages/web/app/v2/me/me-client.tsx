'use client';

import { useState } from 'react';
import useSWR from 'swr';
import type { ProfileData } from '../../../lib/data/worker-profile';
import { fmtDay } from '../../../lib/format-time';
import { t, type Lang } from '../../../lib/i18n/strings';
import { swrFetcher } from '../../../lib/swr-fetcher';
import { useHydrated } from '../../../lib/swr-session-cache';
import { g } from '../../../lib/v2/strings';
import { NotificationsOptin } from '../../components/notifications-optin';
import { LangSwitcher } from '../../app/lang-switcher';
import { ProfileForm, type ProfileOptions } from '../../app/profile/profile-form';
import { localPhone, post } from '../parts';
import { GuardTabs } from '../shift/guard-tabs';
import { Icon, LogOut, Sheet } from '../ui';

interface Off { today: string; leaves: Array<{ id: string; from: string; to: string; status: string; reason: string }> }

export function MeClient({ lang, manager, profile, options }: { lang: Lang; manager: boolean; profile: ProfileData; options: ProfileOptions }) {
  const { data, mutate } = useSWR<Off>('/api/v2/leave-request', swrFetcher);
  const hydrated = useHydrated(); // the browser may remember the list; the server page can't
  const [ask, setAsk] = useState(false);
  const range = (l: { from: string; to: string }) => (l.from === l.to ? fmtDay(l.from, lang) : `${fmtDay(l.from, lang)} – ${fmtDay(l.to, lang)}`);
  return (
    <div className="guard" dir={lang === 'he' ? 'rtl' : 'ltr'} lang={lang}>
      <main className="page">
        <div><h1><bdi>{profile.name}</bdi></h1><p className="txt"><bdi dir="ltr">{localPhone(profile.phone)}</bdi></p></div>
        <section className="card"><h2>{g('language', lang)}</h2><div className="langs"><LangSwitcher lang={lang} /></div></section>
        <NotificationsOptin lang={lang} />
        {profile.telegramLinked ? <div className="line ok"><Icon name="check" /><span>{t('profile.tgConnected', lang)}</span></div>
          : profile.telegramConnectUrl && <a className="btn soft" href={profile.telegramConnectUrl} target="_blank" rel="noopener noreferrer"><Icon name="msg" /><span>{t('profile.tgConnect', lang)}</span></a>}
        <section className="card">
          <h2>{g('daysOff', lang)}</h2>
          {hydrated && data?.leaves.map((l) => (
            <div key={l.id}><b>{range(l)}</b><div className="pills"><span className={`pill ${l.status === 'approved' ? 'ok' : l.status === 'pending' ? 'off' : ''}`}>{l.status === 'approved' && <Icon name="check" />}{g(l.status === 'approved' ? 'offYes' : l.status === 'pending' ? 'offWaiting' : 'offNo', lang)}</span></div></div>
          ))}
          <button type="button" className="btn soft" onClick={() => setAsk(true)}><Icon name="cal" /><span>{g('askOff', lang)}</span></button>
        </section>
        <details className="card more"><summary>{g('details', lang)}<Icon name="chev" /></summary><ProfileForm initial={profile.answers} options={options} lang={lang} submitLabel={t('common.save', lang)} /></details>
        <LogOut label={t('common.logout', lang)} />
      </main>
      <div className="foot"><GuardTabs lang={lang} manager={manager} tab="me" /></div>
      {ask && <AskOff lang={lang} today={data?.today ?? new Date().toISOString().slice(0, 10)} onClose={() => setAsk(false)} onSent={() => void mutate()} />}
    </div>
  );
}

function AskOff({ lang, today, onClose, onSent }: { lang: Lang; today: string; onClose: () => void; onSent: () => void }) {
  const [from, setFrom] = useState(''), [to, setTo] = useState(''), [reason, setReason] = useState('');
  const [state, setState] = useState<'' | 'busy' | 'sent'>(''), [problem, setProblem] = useState('');
  async function send() {
    setState('busy'); setProblem('');
    const r = await post('/api/v2/leave-request', { from, to: to || from, reason });
    if (r.ok) { setState('sent'); return onSent(); }
    setState('');
    setProblem(r.status === 409 ? g('offExists', lang) : r.status === 400 ? g('offDates', lang) : t('checkin.network', lang));
  }
  return (
    <Sheet title={g('askOff', lang)} onClose={onClose}>
      {state === 'sent' ? <div className="line ok" role="status"><Icon name="check" /><span>{g('offSent', lang)}</span></div> : (
        <>
          <label className="tin plain"><span>{g('from', lang)}</span><input type="date" min={today} value={from} onChange={(e) => { setFrom(e.target.value); if (to && to < e.target.value) setTo(''); }} /></label>
          <label className="tin plain"><span>{g('to', lang)}</span><input type="date" min={from || today} value={to || from} onChange={(e) => setTo(e.target.value)} /></label>
          <label className="tin plain"><span>{g('reason', lang)}</span><input type="text" dir="auto" maxLength={200} value={reason} onChange={(e) => setReason(e.target.value)} /></label>
          {problem && <div className="line now" role="alert"><Icon name="alert" /><span>{problem}</span></div>}
          <button type="button" className="btn pri" disabled={!from || state === 'busy'} onClick={() => void send()}>{state === 'busy' ? t('checkin.saving', lang) : g('send', lang)}</button>
        </>
      )}
      <button type="button" className="btn out" onClick={onClose}>{state === 'sent' ? g('close', lang) : t('common.cancel', lang)}</button>
    </Sheet>
  );
}
