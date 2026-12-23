'use client';

import { useState } from 'react';
import Link from 'next/link';
import useSWR from 'swr';
import type { CheckinData } from '../../../lib/data/worker-checkin';
import type { MyDay, MyDays } from '../../../lib/v2/my-days';
import { fmtDay } from '../../../lib/format-time';
import { t, type Lang } from '../../../lib/i18n/strings';
import { swrFetcher } from '../../../lib/swr-fetcher';
import { useHydrated } from '../../../lib/swr-session-cache';
import { fmtMins, g, ltr } from '../../../lib/v2/strings';
import { post } from '../parts';
import { GuardTabs } from '../shift/guard-tabs';
import { Icon, Sheet } from '../ui';

const LOCALE: Record<Lang, string> = { ru: 'ru-RU', en: 'en-GB', he: 'he-IL' };
const step = (m: string, n: number) => { const d = new Date(`${m}-15T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() + n); return d.toISOString().slice(0, 7); };
const special = (iso: string, holidays: Record<string, string>) => new Date(`${iso}T00:00:00Z`).getUTCDay() >= 5 || !!holidays[iso];
const ddmm = (iso: string) => `${iso.slice(8)}.${iso.slice(5, 7)}`;

/** A guard's month: what is ahead, what was worked, and a way to say that something is wrong. */
export function DaysClient({ lang, manager }: { lang: Lang; manager: boolean }) {
  const [month, setMonth] = useState('');
  const { data, error, mutate } = useSWR<MyDays>(`/api/v2/days${month ? `?month=${month}` : ''}`, swrFetcher, { keepPreviousData: true });
  const ahead = useSWR<CheckinData>('/api/worker/checkin', swrFetcher);
  const hydrated = useHydrated();
  const [ask, setAsk] = useState<MyDay | null>(null);
  const [all, setAll] = useState(false);
  const ready = hydrated && data;
  const current = data?.today.slice(0, 7) ?? '';
  const shown = month || current;
  const label = shown && new Intl.DateTimeFormat(LOCALE[lang], { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${shown}-15T00:00:00Z`));
  const name = label.charAt(0).toUpperCase() + label.slice(1).replace(' г.', '');
  const answers = new Map(ahead.data?.tomorrow?.map((s) => [s.instanceId, s.confirmed]));

  const state = (d: MyDay) => {
    switch (d.state) {
      case 'missing': return <span className="pill next"><Icon name="alert" />{g('noRecord', lang)}</span>;
      case 'noOut': return <span className="pill next"><Icon name="alert" />{g('noOut', lang)}</span>;
      case 'open': return <span className="pill ok"><Icon name="check" />{g('onSite', lang)}</span>;
      case 'absent': return <span className="pill">{g('absent', lang)}</span>;
      case 'typed': return <span className="pill off">{g('typed', lang)}</span>;
      default: return d.approved ? <span className="pill ok"><Icon name="check" />{g('approved', lang)}</span> : <span className="pill">{g('waiting', lang)}</span>;
    }
  };

  return (
    <div className="guard" dir={lang === 'he' ? 'rtl' : 'ltr'} lang={lang}>
      <main className="page">
        <h1>{g('days', lang)}</h1>
        {error && <div className="line now" role="alert"><Icon name="alert" /><span>{g('loadFail', lang)}</span></div>}
        {error && <button type="button" className="btn soft" onClick={() => void mutate()}>{t('checkin.retry', lang)}</button>}
        {!ready ? !error && <div className="tot" aria-busy="true"><div>{g('soFar', lang)}<b>…</b></div></div> : (
          <>
            <div className="monthbar">
              <button type="button" className="ic back-chev" aria-label={g('prevMonth', lang)} onClick={() => setMonth(step(shown, -1))}><Icon name="chev" /></button>
              <b>{name}</b>
              <button type="button" className="ic" aria-label={g('nextMonth', lang)} disabled={shown >= current} onClick={() => setMonth(step(shown, 1))}><Icon name="chev" /></button>
            </div>
            <div className="tot"><div>{shown === current ? g('soFar', lang) : g('inMonth', lang)}<b>{fmtMins(data.total * 60, lang)}</b></div><span>{data.approvedUntil >= `${shown}-01` ? g('approvedTo', lang, { day: ddmm(data.approvedUntil) }) : g('notApproved', lang)}</span></div>
            {shown === current && (
              <section>
                <h2>{g('comingUp', lang)}</h2>
                {ahead.data && !ahead.data.upcoming.length && <p className="txt">{g('noneAhead', lang)}</p>}
                {!!ahead.data?.upcoming.length && (
                  <div className="list">
                    {ahead.data.upcoming.slice(0, all ? 60 : 3).map((s) => (
                      <Link key={s.instanceId} className="row" href={`/v2/shift/site/${encodeURIComponent(s.instanceId)}`}>
                        <span className="t"><b>{fmtDay(s.date, lang)}</b><small><bdi>{s.location}</bdi>, <span dir="ltr">{s.start}–{s.end}</span></small></span>
                        {answers.get(s.instanceId) === 'yes' && <span className="pill ok"><Icon name="check" />{g('confirmed', lang)}</span>}
                        {answers.get(s.instanceId) === 'no' && <span className="pill">{g('cant', lang)}</span>}
                        <Icon name="chev" />
                      </Link>
                    ))}
                  </div>
                )}
                {!all && (ahead.data?.upcoming.length ?? 0) > 3 && <button type="button" className="btn soft" onClick={() => setAll(true)}>{g('showAll', lang, { n: String(ahead.data!.upcoming.length) })}</button>}
              </section>
            )}
            <section>
            <h2>{g('worked', lang)}</h2>
            {!data.days.length ? <p className="txt">{g('noDays', lang)}</p> : (
              <div className="list">
                {data.days.map((d) => (
                  <button key={d.key} type="button" className={`row ${special(d.date, data.holidays) ? 'fsrow' : ''}`} onClick={() => setAsk(d)}>
                    <span className="t"><b>{fmtDay(d.date, lang)}</b><small><bdi>{d.location}</bdi>{d.in && <>, <span dir="ltr">{d.in}–{d.out || '…'}</span></>}</small><small className="pills">{state(d)}</small></span>
                    {d.hours > 0 && <span className="n">{fmtMins(d.hours * 60, lang)}</span>}
                  </button>
                ))}
              </div>
            )}
            </section>
            <a className="btn out" href="/app/hours" target="_blank" rel="noreferrer">{g('typeHours', lang)}</a>
          </>
        )}
      </main>
      <div className="foot"><GuardTabs lang={lang} manager={manager} tab="days" /></div>
      {ask && <DaySheet d={ask} lang={lang} pill={state(ask)} onClose={() => setAsk(null)} />}
    </div>
  );
}

function DaySheet({ d, lang, pill, onClose }: { d: MyDay; lang: Lang; pill: React.ReactNode; onClose: () => void }) {
  const [text, setText] = useState(''), [open, setOpen] = useState(false);
  const [sent, setSent] = useState<'' | 'busy' | 'ok' | 'before' | 'failed'>('');
  const time = d.in ? `${d.in}–${d.out || '…'}` : '';
  async function send() {
    setSent('busy');
    const r = await post('/api/v2/question', { date: d.date, location: d.location, time, text });
    setSent(!r.ok ? 'failed' : r.repeat ? 'before' : 'ok');
  }
  return (
    <Sheet title={fmtDay(d.date, lang)} onClose={onClose}>
      <p><bdi>{d.location}</bdi>{d.start && <><br />{g('planned', lang, { time: ltr(`${d.start}–${d.end}`) })}</>}{time && <><br />{g('recordedAs', lang, { time: ltr(time) })}{d.hours > 0 && `, ${fmtMins(d.hours * 60, lang)}`}</>}</p>
      <div>{pill}</div>
      {d.state === 'typed' && <p>{g('typedNote', lang)}</p>}
      {sent === 'ok' || sent === 'before' ? <div className={`line ${sent === 'ok' ? 'ok' : 'next'}`} role="status"><Icon name={sent === 'ok' ? 'check' : 'info'} /><span>{g(sent === 'ok' ? 'sentOk' : 'sentBefore', lang)}</span></div>
        : !open ? <button type="button" className="btn soft" onClick={() => setOpen(true)}><Icon name="msg" /><span>{g('wrong', lang)}</span></button> : (
          <>
            <label className="tin plain"><span>{g('wrongWhat', lang)}</span><textarea rows={3} dir="auto" maxLength={300} value={text} onChange={(e) => setText(e.target.value)} /></label>
            {sent === 'failed' && <div className="line now" role="alert"><Icon name="alert" /><span>{t('checkin.network', lang)}</span></div>}
            <button type="button" className="btn pri" disabled={!text.trim() || sent === 'busy'} onClick={() => void send()}>{sent === 'busy' ? t('checkin.saving', lang) : g('send', lang)}</button>
          </>
        )}
      <button type="button" className="btn out" onClick={onClose}>{g('close', lang)}</button>
    </Sheet>
  );
}
