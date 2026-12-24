'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import Link from 'next/link';
import useSWR from 'swr';
import type { CheckinData, InstanceWithAttendance, UpcomingShift } from '../../../lib/data/worker-checkin';
import { guardView, type GuardView } from '../../../lib/v2/guard-state';
import { fmtMeters, fmtMins, g, isolate, ltr, plain } from '../../../lib/v2/strings';
import { t, tf, type Lang, type StringKey } from '../../../lib/i18n/strings';
import { fmtDay, formatHmInTz, minusMinutes } from '../../../lib/format-time';
import { compressImage } from '../../../lib/image-compress';
import { swrFetcher } from '../../../lib/swr-fetcher';
import { useHydrated } from '../../../lib/swr-session-cache';
import { DebugGeoPanel } from '../../app/checkin/debug-geo-panel';
import { GeoPoller } from '../../app/checkin/geo-poller';
import { Cat, Icon, Sheet, telHref, type IconName } from '../ui';
import { GuardTabs } from './guard-tabs';
import { takePhoto } from './take-photo';
import { NoPosition, useLocation } from './use-location';

type Action = 'in' | 'out';
interface Contact { name: string; phone: string }
/** Something stopped a check-in or check-out. One place shows it, always with a way forward. */
interface Problem { item: InstanceWithAttendance; action: Action; kind: 'zone' | 'denied' | 'nosignal' | 'offline' | 'other'; text: string; code?: string; lat?: number; lng?: number }
type Open =
  | { k: 'early'; item: InstanceWithAttendance }
  | { k: 'photo'; item: InstanceWithAttendance; action: Action; reason?: string }
  | { k: 'late'; item: InstanceWithAttendance }
  | { k: 'problem'; problem: Problem };

const post = (url: string, body: unknown) =>
  fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

/** The current time, for countdowns. */
function useNow(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(id);
  }, []);
  return now;
}

export function ShiftClient({ lang, manager }: { lang: Lang; manager: boolean }) {
  const [told, setTold] = useState<Record<string, 'sending' | 'sent' | 'failed'>>({});
  // After a call for help the manager may check them in: look every 20 seconds until something changes.
  const { data, error, mutate } = useSWR<CheckinData>('/api/worker/checkin', swrFetcher, { refreshInterval: Object.values(told).includes('sent') ? 20_000 : 0 });
  const hydrated = useHydrated();
  const now = useNow();
  const first = data?.items[0];
  const nearEnd = first?.attendance?.status === 'open' && Date.parse(first.endAt) - now < 30 * 60_000;
  // Follow the phone only while the answer changes the screen: before the start and near the end.
  const { loc, locate, fresh } = useLocation(!!first && (nearEnd || (!first.attendance && first.instance.status !== 'cancelled' && now < Date.parse(first.endAt))));
  const camera = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState<Open | null>(null);
  const [busy, setBusy] = useState(false);
  const [offsite, setOffsite] = useState(false);
  const [toast, setToast] = useState('');
  useEffect(() => {
    if (!toast) return;
    const id = setTimeout(() => setToast(''), 4000);
    return () => clearTimeout(id);
  }, [toast]);

  if (!data || !hydrated) {
    return (
      <div className="guard" dir={lang === 'he' ? 'rtl' : 'ltr'} lang={lang}>
        <header className="hero" aria-busy={!error}><h1>{'\u00a0'}</h1><Cat mood="rest" /></header>
        <div className="body">{error && <><div className="line now"><Icon name="alert" /><span>{g('loadFail', lang)}</span></div><button type="button" className="btn soft" onClick={() => void mutate()}>{t('checkin.retry', lang)}</button></>}</div>
        <div className="foot"><GuardTabs lang={lang} manager={manager} /></div>
      </div>
    );
  }

  const view = guardView(data, now, loc);
  const item = view.kind === 'off' ? null : view.item;
  const time = (iso: string) => formatHmInTz(iso, data.tz);

  // ── Who to contact: the site's own contact, else the company number ──
  const contactOf = (it: InstanceWithAttendance | null): Contact =>
    it ? { name: it.contactName, phone: it.contactPhone } : { name: data.siteContact?.name ?? '', phone: data.siteContact?.phone ?? '' };
  /** A text that sends people to "the manager" names the site's contact instead, when there is one. */
  const say = (key: StringKey, who: Contact, params: Record<string, string> = {}) =>
    plain(who.name ? tf(`${key}Named` as StringKey, lang, { ...params, name: who.name }) : tf(key, lang, params));
  const callOf = (who: Contact) => {
    const phone = who.phone || data.managerPhone;
    return phone ? { phone, shown: who.phone, label: who.phone && who.name ? tf('checkin.callNamed', lang, { name: isolate(who.name) }) : t('checkin.callManager', lang) } : null;
  };
  // Plain functions, not components: a component made inside a render loses focus on every refresh.
  const callButton = (who: Contact) => {
    const c = callOf(who);
    return c && <a className="btn soft" href={telHref(c.phone)}><Icon name="phone" /><span>{c.label}{c.shown && <> <small dir="ltr">{c.shown}</small></>}</span></a>;
  };

  async function tell(key: string, body: unknown): Promise<'sent' | 'repeat' | 'failed'> {
    setTold((s) => ({ ...s, [key]: 'sending' }));
    let result: 'sent' | 'repeat' | 'failed' = 'failed';
    try {
      const res = await post('/api/v2/help', body);
      // The server passes on one message per shift every 10 minutes and says when it kept one back.
      if (res.ok) result = ((await res.json().catch(() => ({}))) as { repeat?: boolean }).repeat ? 'repeat' : 'sent';
    } catch { /* shown below */ }
    setTold((s) => ({ ...s, [key]: result === 'failed' ? 'failed' : 'sent' }));
    return result;
  }
  const tellButton = (id: string, body: () => unknown) => (
    told[id] === 'sent'
      ? <div className="line ok" role="status"><Icon name="check" /><span>{plain(t('checkin.toldManager', lang))}</span></div>
      : <>
        <button type="button" className="btn out" disabled={told[id] === 'sending'} onClick={() => void tell(id, body())}>
          <Icon name="msg" /><span>{told[id] === 'sending' ? t('checkin.saving', lang) : t('checkin.tellManager', lang)}</span>
        </button>
        {told[id] === 'failed' && <div className="line now" role="alert"><Icon name="alert" /><span>{t('checkin.network', lang)}</span></div>}
      </>
  );

  // ── Check in and out ──
  function fail(problem: Problem) { setOpen({ k: 'problem', problem }); }

  async function record(it: InstanceWithAttendance, action: Action, opts: { reason?: string; photo?: string }) {
    setBusy(true);
    const who = contactOf(it);
    let at: { lat?: number; lng?: number } = {};
    try {
      const { lat, lng } = await fresh();
      at = { lat, lng };
      const res = await post('/api/v2/checkin', { instanceId: it.instance.id, action, lat, lng, photo: opts.photo, confirmEarly: !!opts.reason, earlyReason: opts.reason });
      const body = await res.json().catch(() => ({})) as { ok?: boolean; error?: string; end?: string };
      if (res.ok && body.ok) {
        setOpen(null);
        setOffsite(false);
        await mutate();
        return;
      }
      const code = body.error ?? `http ${res.status}`;
      if (code === 'outside_geofence') return fail({ item: it, action, kind: 'zone', text: say('checkin.outsideBlocked', who), ...at });
      if (code === 'early_checkout') return setOpen({ k: 'early', item: it });
      if (code === 'selfie_required') return setOpen({ k: 'photo', item: it, action, reason: opts.reason });
      const text: Record<string, string> = {
        'open elsewhere': t('checkin.openElsewhere', lang), too_soon: t('checkin.tooSoon', lang), cancelled: t('checkin.cancelled', lang),
        'already finished': say('checkin.alreadyFinished', who), 'shift over': say('checkin.missedShift', who, { end: body.end ?? it.instance.end }),
      };
      fail({ item: it, action, kind: 'other', text: text[code] ?? say('checkin.generic', who), code, ...at });
      void mutate();
    } catch (e) {
      if (e instanceof NoPosition) fail({ item: it, action, kind: e.kind, text: t(e.kind === 'denied' ? 'checkin.geoDenied' : 'checkin.noSignal', lang) });
      else fail({ item: it, action, kind: 'offline', text: t('checkin.offline', lang), ...at }); // fetch() throws without a connection
    } finally {
      setBusy(false);
    }
  }

  /** Runs straight from a tap: the camera only opens then. */
  async function go(it: InstanceWithAttendance, action: Action, reason?: string) {
    if (action === 'out' && !reason && Date.now() < Date.parse(it.endAt) - 15 * 60_000) return setOpen({ k: 'early', item: it });
    if (!(action === 'in' ? it.selfieStart : it.selfieEnd)) return record(it, action, { reason });
    const photo = camera.current && await takePhoto(camera.current);
    if (!photo) return setOpen({ k: 'photo', item: it, action, reason });
    return record(it, action, { reason, photo: await compressImage(photo) });
  }

  async function answer(instanceId: string, yes: boolean) {
    try {
      const res = await post('/api/v2/confirm', { instanceId, answer: yes ? 'yes' : 'no' });
      if (!res.ok) setToast(t(res.status === 404 || res.status === 403 ? 'checkin.confirmGone' : 'checkin.network', lang));
      await mutate();
    } catch { setToast(t('checkin.network', lang)); }
  }

  const who = contactOf(item);
  const next = view.kind === 'todo' || view.kind === 'on' ? null : view.next;
  const later = data.upcoming.filter((u) => u.instanceId !== next?.instanceId);
  const siteHref = (id: string) => `/v2/shift/site/${encodeURIComponent(id)}`;
  const mapHref = item?.wazeUrl || item?.mapsUrl || '';

  return (
    <div className="guard" dir={lang === 'he' ? 'rtl' : 'ltr'} lang={lang}>
      {/* Local development only: pretend to be at the site or away from it. Never in a production build. */}
      {process.env.NODE_ENV !== 'production' && <DebugGeoPanel site={first?.site ?? null} onChange={locate} />}
      <Hero view={view} lang={lang} clock={time(new Date(now).toISOString())} day={fmtDay(data.today, lang)} next={next} />

      <main className="body">
        {data.stale.map((st) => {
          const c = { name: st.contactName ?? '', phone: st.contactPhone ?? '' };
          return (
            <div key={st.instanceId} className="card">
              <p>{say('checkin.stale', c, { date: `${st.date.slice(8, 10)}.${st.date.slice(5, 7)}`, location: st.location || '–' })}</p>
              {tellButton(st.instanceId, () => ({ instanceId: st.instanceId, kind: 'other', problem: `Не отметил(а) уход: ${st.date} ${st.location}` }))}
              {callButton(c)}
            </div>
          );
        })}

        {item && (
          <>
            <div className="site"><b><bdi>{item.instance.location}</bdi></b><span dir="ltr">{item.instance.start}–{item.instance.end}</span></div>
            {item.role && <p className="role"><bdi>{item.role}</bdi></p>}
          </>
        )}
        {view.kind === 'todo' && <PlaceLine view={view} lang={lang} />}
        {view.kind === 'on' && (
          <>
            <div className="line ok"><Icon name="check" /><span>{since(view.item, lang, time)}</span></div>
            {offsite && <div className="line next" role="status"><Icon name="alert" /><span>{t('checkin.offsite', lang)}</span></div>}
          </>
        )}
        {(view.kind === 'missed' || view.kind === 'cancelled') && (
          <p style={{ fontSize: 17 }}>{view.kind === 'missed' ? say('checkin.missedShift', who, { end: view.item.instance.end }) : t('checkin.cancelled', lang)}</p>
        )}
        {view.kind === 'missed' && (
          <>
            {tellButton(view.item.instance.id, () => ({ instanceId: view.item.instance.id, kind: 'other', problem: `Смена прошла без отметки: ${view.item.instance.date} ${view.item.instance.start}–${view.item.instance.end}` }))}
            {callButton(who)}
          </>
        )}
        {item && (view.kind === 'todo' || view.kind === 'on') && (
          <div className="quick">
            {view.kind === 'todo' && view.startsInMins <= 180 && <button type="button" onClick={() => setOpen({ k: 'late', item })}><Icon name="clock" /><span>{g('imLate', lang)}</span></button>}
            {(view.kind === 'on' || view.startsInMins > 180) && mapHref && <a href={mapHref} target="_blank" rel="noreferrer"><Icon name="route" /><span>{g('directions', lang)}</span></a>}
            {callOf(who) && <a href={telHref(callOf(who)!.phone)}><Icon name="phone" /><span>{callOf(who)!.label}</span>{callOf(who)!.shown && <small dir="ltr">{callOf(who)!.shown}</small>}</a>}
            <Link href={siteHref(item.instance.id)}><Icon name="info" /><span>{t('site.open', lang)}</span></Link>
          </div>
        )}
        {view.kind === 'on' && <GeoPoller instanceId={view.item.instance.id} lang={lang} url="/api/v2/geo" onZone={(inside) => setOffsite(!inside)} />}

        {next && <NextShift next={next} lang={lang} confirmed={data.tomorrow?.find((s) => s.instanceId === next.instanceId)?.confirmed} onAnswer={answer}
          call={callButton({ name: next.contactName, phone: next.contactPhone })} siteHref={siteHref(next.instanceId)} />}

        {view.kind === 'off' && (
          <div className="card">
            <p>{say(next ? 'checkin.noShiftHelp' : 'checkin.noShiftsHelp', who)}</p>
            {tellButton('noshift', () => ({ kind: 'noshift', noneAhead: !next }))}
            {!next && callButton(who)}
          </div>
        )}

        {data.items.length > 1 && (
          <>
            <h2 className="lab">{g('alsoToday', lang)}</h2>
            <div className="list">{data.items.slice(1).map((o) => <ShiftRow key={o.instance.id} href={siteHref(o.instance.id)} title={ltr(`${o.instance.start}–${o.instance.end}`)} place={o.instance.location} done={o.attendance?.hours ? fmtMins(Number(o.attendance.hours) * 60, lang) : ''} />)}</div>
          </>
        )}
        {later.length > 0 && (
          <>
            <h2 className="lab">{t('checkin.laterShifts', lang)}</h2>
            <div className="list">{later.slice(0, 7).map((s) => <ShiftRow key={s.instanceId} href={siteHref(s.instanceId)} title={fmtDay(s.date, lang)} place={s.location} time={`${s.start}–${s.end}`} />)}</div>
          </>
        )}
      </main>

      <div className="foot">
        <MainButton view={view} lang={lang} busy={busy} mapHref={mapHref} locate={locate} onGo={go}
          onStuck={(it, where) => fail(where === 'far'
            ? { item: it, action: 'in', kind: 'zone', text: g('walk', lang), ...(loc.kind === 'fix' ? { lat: loc.lat, lng: loc.lng } : {}) }
            : { item: it, action: 'in', kind: where, text: t(where === 'denied' ? 'checkin.geoDenied' : 'checkin.noSignal', lang) })} />
        <GuardTabs lang={lang} manager={manager} />
      </div>
      <input ref={camera} type="file" accept="image/*" capture="user" hidden />

      {open?.k === 'late' && (
        <Sheet title={g('howLate', lang)} onClose={() => setOpen(null)}>
          {[10, 20, 30, 60].map((m) => (
            <button key={m} type="button" className="btn soft" disabled={told.late === 'sending'} onClick={async () => {
              const result = await tell('late', { instanceId: open.item.instance.id, kind: 'other', lateMins: m, problem: m === 60 ? 'Опаздывает на час или больше' : `Опаздывает на ${m} мин` });
              setOpen(null);
              setToast(result === 'failed' ? t('checkin.network', lang) : g(result === 'repeat' ? 'lateRepeat' : 'lateSent', lang));
            }}>{m === 60 ? g('hourOrMore', lang) : fmtMins(m, lang)}</button>
          ))}
          <button type="button" className="btn out" onClick={() => setOpen(null)}>{t('common.cancel', lang)}</button>
        </Sheet>
      )}
      {open?.k === 'early' && (
        <Sheet title={t('checkin.earlyWhy', lang)} onClose={() => setOpen(null)}>
          <p>{tf('checkin.earlyConfirm', lang, { end: open.item.instance.end })}</p>
          {(['sick', 'released', 'other'] as const).map((r) => (
            <button key={r} type="button" className="btn soft" disabled={busy} onClick={() => void go(open.item, 'out', r)}>{t(`checkin.reason.${r}`, lang)}</button>
          ))}
          <button type="button" className="btn pri" onClick={() => setOpen(null)}>{t('checkin.earlyNo', lang)}</button>
        </Sheet>
      )}
      {open?.k === 'photo' && (
        <Sheet title={t('checkin.selfieRequired', lang)} onClose={() => setOpen(null)}>
          <p>{t(open.action === 'in' ? 'checkin.selfieStartWhy' : 'checkin.selfieEndWhy', lang)}</p>
          <button type="button" className="btn pri" disabled={busy} onClick={() => void go(open.item, open.action, open.reason)}><Icon name="cam" /><span>{busy ? t('checkin.saving', lang) : g('takePhoto', lang)}</span></button>
          <button type="button" className="btn out" onClick={() => setOpen(null)}>{t('common.cancel', lang)}</button>
        </Sheet>
      )}
      {open?.k === 'problem' && (() => {
        const p = open.problem, c = contactOf(p.item);
        const distance = p.kind === 'zone' && view.kind === 'todo' && view.meters !== null ? fmtMeters(view.meters, lang) : '';
        return (
          <Sheet title={p.kind === 'zone' ? g('notThere', lang) : p.text} onClose={() => setOpen(null)}>
            {distance && <div className="line now"><Icon name="pin" /><span>{g('fromSite', lang, { d: distance })}</span></div>}
            {p.kind === 'zone' && <p>{p.text}</p>}
            {p.kind === 'denied' && <p>{t('checkin.geoDeniedHow', lang)}</p>}
            <button type="button" className="btn pri" disabled={busy} onClick={() => {
              setOpen(null);
              if (p.kind === 'other' || p.kind === 'offline') void go(p.item, p.action);
              else locate();
            }}>
              {p.kind === 'zone' && <Icon name="pin" />}<span>{p.kind === 'zone' ? g('checkAgain', lang) : t('checkin.retry', lang)}</span>
            </button>
            {p.kind !== 'offline' && tellButton(`${p.item.instance.id}:${p.kind}`, () => p.kind === 'other'
              ? { instanceId: p.item.instance.id, kind: 'other', problem: `${p.text}${p.code ? ` (${p.code})` : ''}` }
              : { instanceId: p.item.instance.id, kind: p.kind, lat: p.lat, lng: p.lng })}
            {callButton(c)}
          </Sheet>
        );
      })()}
      {toast && <div className="toast" role="status">{toast}</div>}
    </div>
  );
}

// ── Parts ──

function since(item: InstanceWithAttendance, lang: Lang, time: (iso: string) => string): string {
  const inAt = item.attendance?.checkInAt ?? '';
  const s = time(inAt);
  return Date.parse(inAt) < Date.parse(item.startAt) ? g('sincePaid', lang, { s, p: item.instance.start }) : g('since', lang, { s });
}

function Hero({ view, lang, clock, day, next }: { view: GuardView; lang: Lang; clock: string; day: string; next: UpcomingShift | null }) {
  let k = '', big = '', sub = '', tone = '', xl = false, mood: 'open' | 'rest' | 'wide' = 'open';
  let progress: number | null = null;
  const nextLine = next ? g('nextOne', lang, { day: fmtDay(next.date, lang), time: next.start }) : plain(t('checkin.noUpcoming', lang));
  if (view.kind === 'todo') {
    const { startsInMins: mins, item, meters } = view;
    if (view.where === 'here') { k = g('madeIt', lang); big = g('ready', lang); sub = ltr(`${item.instance.start}–${item.instance.end}`); }
    else if (view.where === 'far' && view.soon) { k = g('tooFar', lang); big = g('away', lang, { d: fmtMeters(meters!, lang) }); tone = 'now'; mood = 'wide'; }
    else if (mins > 0) { k = g('startsIn', lang); big = fmtMins(mins, lang); xl = true; sub = g('beThere', lang, { time: minusMinutes(item.instance.start, item.arriveEarlyMins) }); }
    else { k = g('started', lang); big = g('ago', lang, { x: fmtMins(-mins, lang) }); tone = 'now'; mood = 'wide'; }
  } else if (view.kind === 'on') {
    tone = 'ok';
    k = g('onShift', lang);
    progress = view.progress;
    big = view.leftMins > 0 ? g('left', lang, { x: fmtMins(view.leftMins, lang) }) : g('canFinish', lang);
    if (view.leftMins <= 0) sub = g('timeUp', lang, { e: view.item.instance.end });
  } else if (view.kind === 'done') {
    tone = 'ok'; mood = 'rest';
    k = g('done', lang);
    big = view.item.attendance?.hours ? g('recorded', lang, { x: fmtMins(Number(view.item.attendance.hours) * 60, lang) }) : g('done', lang);
  } else {
    mood = 'rest';
    big = g(view.kind === 'off' ? 'off' : view.kind === 'missed' ? 'over' : 'cancelled', lang);
    sub = nextLine;
  }
  return (
    <header className="hero" data-tone={tone}>
      <div className="top"><span>{day}</span><span dir="ltr">{clock}</span></div>
      {k && <p className="k">{k}</p>}
      <h1 className={xl ? 'xl' : ''}>{big}</h1>
      {progress !== null && <div className="prog" aria-hidden="true"><i style={{ width: `${Math.max(3, progress * 100)}%` }} /></div>}
      {sub && <p className="sub">{sub}</p>}
      <Cat mood={mood} />
    </header>
  );
}

function PlaceLine({ view, lang }: { view: Extract<GuardView, { kind: 'todo' }>; lang: Lang }) {
  const d = view.meters === null ? '' : fmtMeters(view.meters, lang);
  const [look, icon, text]: [string, IconName, string] =
    view.where === 'here' ? ['ok', 'check', g('atSite', lang)]
      : view.where === 'far' ? (view.soon ? ['now', 'pin', g('notThere', lang)] : ['', 'pin', g('fromSite', lang, { d })])
        : view.where === 'checking' ? ['', 'pin', g('checking', lang)]
          : view.where === 'ask' ? ['', 'pin', g('needPlace', lang)]
            : ['next', 'alert', t(view.where === 'denied' ? 'checkin.geoDenied' : 'checkin.noSignal', lang)];
  return <div className={`line ${look}`} role="status"><Icon name={icon} /><span>{text}</span></div>;
}

/** One main action per state. Nothing here when there is nothing to do. */
function MainButton({ view, lang, busy, mapHref, locate, onGo, onStuck }: {
  view: GuardView; lang: Lang; busy: boolean; mapHref: string; locate: () => void;
  onGo: (item: InstanceWithAttendance, action: Action) => void; onStuck: (item: InstanceWithAttendance, where: 'far' | 'denied' | 'nosignal') => void;
}) {
  if (view.kind !== 'todo' && view.kind !== 'on') return null;
  const { item } = view;
  let button: ReactNode;
  if (busy) button = <button type="button" className="btn pri" disabled>{t('checkin.saving', lang)}</button>;
  else if (view.kind === 'on') button = <button type="button" className="btn end" onClick={() => onGo(item, 'out')}>{g('end', lang)}</button>;
  else if (view.where === 'here') button = <button type="button" className="btn pri" onClick={() => onGo(item, 'in')}>{item.selfieStart && <Icon name="cam" />}<span>{g('start', lang)}</span></button>;
  else if (view.where === 'far' && (view.soon || !mapHref)) button = <button type="button" className="btn pri" onClick={() => onStuck(item, 'far')}>{g('whatNow', lang)}</button>;
  else if (view.where === 'far') button = <a className="btn pri" href={mapHref} target="_blank" rel="noreferrer"><Icon name="route" /><span>{g('openDirections', lang)}</span></a>;
  else if (view.where === 'denied' || view.where === 'nosignal') { const { where } = view; button = <button type="button" className="btn pri" onClick={() => onStuck(item, where)}>{g('whatNow', lang)}</button>; }
  else if (view.where === 'checking') button = <button type="button" className="btn pri" disabled>{g('checking', lang)}</button>;
  else button = <button type="button" className="btn pri" onClick={locate}><Icon name="pin" /><span>{g('checkPlace', lang)}</span></button>;
  return <div className="act">{button}</div>;
}

function NextShift({ next, lang, confirmed, onAnswer, call, siteHref }: {
  next: UpcomingShift; lang: Lang; confirmed?: '' | 'yes' | 'no'; onAnswer: (id: string, yes: boolean) => Promise<void>; call: ReactNode; siteHref: string;
}) {
  const [sending, setSending] = useState(false);
  const [change, setChange] = useState(false);
  const send = async (yes: boolean) => { setSending(true); await onAnswer(next.instanceId, yes); setSending(false); setChange(false); };
  const map = next.wazeUrl || next.mapsUrl;
  return (
    <section className="card" aria-label={t('checkin.nextShift', lang)}>
      <div className="site"><b>{fmtDay(next.date, lang)}</b><span dir="ltr">{next.start}–{next.end}</span></div>
      <p>
        <strong><bdi>{next.location}</bdi></strong>
        {next.address && <><br /><bdi>{next.address}</bdi></>}
        {next.arriveEarlyMins > 0 && <><br />{g('beThere', lang, { time: minusMinutes(next.start, next.arriveEarlyMins) })}</>}
      </p>
      {/* Only tomorrow's shifts are asked about, like in the current app. */}
      {confirmed && !change ? (
        <>
          <div className={`line ${confirmed === 'yes' ? 'ok' : ''}`}><Icon name={confirmed === 'yes' ? 'check' : 'info'} /><span>{plain(t(confirmed === 'yes' ? 'checkin.confirmedYes' : 'checkin.confirmedNo', lang))}</span></div>
          <button type="button" className="btn out" onClick={() => setChange(true)}>{t('checkin.changeAnswer', lang)}</button>
        </>
      ) : confirmed !== undefined && (
        <>
          <p><strong>{t('checkin.tomorrowAsk', lang)}</strong></p>
          <div className="pair">
            <button type="button" className="btn pri" disabled={sending} onClick={() => void send(true)}>{g('coming', lang)}</button>
            <button type="button" className="btn out" disabled={sending} onClick={() => void send(false)}>{g('cant', lang)}</button>
          </div>
        </>
      )}
      {call}
      <div className={map ? 'pair' : ''}>
        {map && <a className="btn soft" href={map} target="_blank" rel="noreferrer"><Icon name="route" /><span>{g('directions', lang)}</span></a>}
        <Link className="btn soft" href={siteHref}><Icon name="info" /><span>{t('site.open', lang)}</span></Link>
      </div>
    </section>
  );
}

const ShiftRow = ({ href, title, place, time, done }: { href: string; title: string; place: string; time?: string; done?: string }) => (
  <Link className="row" href={href}>
    <span className="t"><b>{title}</b><small><bdi>{place}</bdi>{time && <>, <span dir="ltr">{time}</span></>}</small></span>{done && <span className="pill ok"><Icon name="check" />{done}</span>}<Icon name="chev" />
  </Link>
);
