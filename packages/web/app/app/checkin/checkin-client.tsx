'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import useSWR, { useSWRConfig } from 'swr';
import type { CheckinData } from '../../../lib/data/worker-checkin';
import { GeoPoller } from './geo-poller';
import { TomorrowCard } from './tomorrow-card';
import { DebugGeoPanel } from './debug-geo-panel';
import { ShiftInfo, SiteLink } from './shift-info';
import { t, tf, fmtHours, DEFAULT_LANG, type Lang } from '../../../lib/i18n/strings';
import { compressImage } from '../../../lib/image-compress';
import { fmtDay, minusMinutes } from '../../../lib/format-time';
import { swrFetcher } from '../../../lib/swr-fetcher';
import { useHydrated } from '../../../lib/swr-session-cache';

/** Texts with a second version that names the place's contact (`<key>Named`). */
type NamedKey = 'checkin.alreadyFinished' | 'checkin.generic' | 'checkin.missedShift' | 'checkin.noShiftHelp' | 'checkin.noShiftsHelp' | 'checkin.outsideBlocked' | 'checkin.stale';

interface CheckinClientProps {
  workerName: string;
  lang?: Lang;
  /** Opened from the "shift tomorrow" reminder: show the tomorrow card even during a shift. */
  fromReminder?: boolean;
}

export function CheckinClient({ workerName, lang = DEFAULT_LANG, fromReminder = false }: CheckinClientProps) {
  const { data } = useSWR<CheckinData>('/api/worker/checkin', swrFetcher);
  const hydrated = useHydrated();
  const { mutate } = useSWRConfig();
  const [busy, setBusy] = useState<string | null>(null);
  const [geofenceWarning, setGeofenceWarning] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  // Shift the last action was for, so any error can be reported to the manager.
  const [lastInstanceId, setLastInstanceId] = useState<string | null>(null);
  const [problemCode, setProblemCode] = useState<string | null>(null);
  // Can't check in/out because of location (outside the zone, permission blocked, no GPS fix):
  // keep what we know so "Tell my manager" can send it and "Try again" can repeat the action.
  const [outside, setOutside] = useState<{ instanceId: string; action: 'in' | 'out'; kind: 'zone' | 'denied' | 'nosignal' | 'offline'; lat?: number; lng?: number } | null>(null);
  // Per-shift "tell my manager" from a card or notice (missed shift, unfinished old shift).
  const [reported, setReported] = useState<Record<string, 'sending' | 'sent' | 'failed'>>({});
  // Location check during an open shift says they're away from the site.
  const [offsite, setOffsite] = useState(false);
  // Leaving early: the server asked to confirm; keep the fix + photo so "Yes" doesn't re-ask for them.
  const [early, setEarly] = useState<{ instanceId: string; end: string; lat?: number; lng?: number; photo?: string } | null>(null);
  // Selfie needed: explain first, open the camera only when the worker taps "Open camera".
  const [selfieFor, setSelfieFor] = useState<{ instanceId: string; action: 'in' | 'out'; reason?: string; lat: number; lng: number; cancelled?: boolean } | null>(null);
  const [helpState, setHelpState] = useState<'idle' | 'sending' | 'sent' | 'failed'>('idle');
  const fileRef = useRef<HTMLInputElement | null>(null);
  const items = data?.items ?? [];
  const upcoming = data?.upcoming ?? [];

  function captureSelfie(): Promise<string | null> {
    const input = fileRef.current;
    if (!input) return Promise.resolve(null);
    return new Promise((resolve) => {
      input.value = '';
      let settled = false;
      const onWindowFocus = () => {
        window.removeEventListener('focus', onWindowFocus);
        // Neither `change` nor `cancel` is guaranteed here (older browsers don't fire
        // `cancel` at all). Give the picker a beat to populate `files`, then bail out
        // if it's still empty — that means the user backed out without picking a photo.
        setTimeout(() => {
          if (!input.files?.length) settle(null);
        }, 500);
      };
      const settle = (value: string | null) => {
        if (settled) return;
        settled = true;
        window.removeEventListener('focus', onWindowFocus);
        input.onchange = null;
        input.oncancel = null;
        resolve(value);
      };
      input.oncancel = () => settle(null);
      input.onchange = () => {
        const file = input.files?.[0];
        if (!file) { settle(null); return; }
        const reader = new FileReader();
        reader.onload = () => settle(typeof reader.result === 'string' ? reader.result : null);
        reader.onerror = () => settle(null);
        reader.readAsDataURL(file);
      };
      window.addEventListener('focus', onWindowFocus);
      input.click();
    });
  }

  async function handleAction(instanceId: string, action: 'in' | 'out', confirmed?: { lat?: number; lng?: number; photo?: string; reason?: string }) {
    // Guard: items haven't loaded yet (data undefined) — the buttons that call this
    // aren't rendered until data is present, but stay defensive rather than trust that.
    if (!data) return;

    setGeofenceWarning(null);
    setActionError(null);
    setOutside(null);
    setEarly(null);
    setHelpState('idle');
    setSelfieFor(null);
    setLastInstanceId(instanceId);
    setProblemCode(null);
    setBusy(instanceId + ':' + action);

    try {
      const item = items.find((it) => it.instance.id === instanceId);
      const needsSelfie = action === 'in' ? !!item?.selfieStart : !!item?.selfieEnd;
      // Leaving early: ask why first, before any camera or location step.
      if (action === 'out' && !confirmed?.reason && item && Date.now() < Date.parse(item.endAt) - 15 * 60000) {
        setEarly({ instanceId, end: item.instance.end });
        setBusy(null);
        return;
      }
      const photo: string | undefined = confirmed?.photo;
      const { lat, lng } = confirmed?.lat !== undefined ? (confirmed as { lat: number; lng: number }) : await getPosition();

      if (needsSelfie && !photo) {
        // Not at the site: say so now, rather than after they've taken the selfie.
        if (item?.site && distanceM(lat, lng, item.site.lat, item.site.lng) > item.site.radiusM) {
          setOutside({ instanceId, action, kind: 'zone', lat, lng });
          setBusy(null);
          return;
        }
        setSelfieFor({ instanceId, action, reason: confirmed?.reason, lat, lng });
        setBusy(null);
        return;
      }


      const res = await fetch('/api/checkin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ instanceId, action, lat, lng, photo, confirmEarly: !!confirmed?.reason, earlyReason: confirmed?.reason }),
      });

      const result = (await res.json()) as {
        ok?: boolean;
        error?: string;
        message?: string;
        hours?: string;
        inGeofence?: boolean;
        end?: string;
      };

      if (res.ok && result.ok) {
        if (result.inGeofence === false) {
          setGeofenceWarning(t('checkin.outsideZone', lang));
        }
        // Revalidate the shift list so the button flips in→out (was router.refresh()).
        await mutate('/api/worker/checkin');
      } else if (result.error === 'early_checkout') {
        setEarly({ instanceId, end: result.end ?? '', lat, lng, photo });
      } else if (result.error === 'open elsewhere') {
        setActionError(t('checkin.openElsewhere', lang));
        await mutate('/api/worker/checkin');
      } else if (result.error === 'already finished') {
        setActionError(say('checkin.alreadyFinished', instanceId));
        await mutate('/api/worker/checkin');
      } else if (result.error === 'too_soon') {
        setActionError(t('checkin.tooSoon', lang));
      } else if (result.error === 'outside_geofence') {
        setOutside({ instanceId, action, kind: 'zone', lat, lng });
      } else {
        // Regression note: a geofence-blocked checkout returns 422 (res.ok === false), so it
        // always lands here as a blocking actionError — it can never fall into the soft
        // geofenceWarning branch above, which only fires on a successful (res.ok) response.
        // Server wording is English/technical: show a plain message, send the raw reason to the manager.
        const known: Record<string, string> = {
          'shift over': say('checkin.missedShift', instanceId, { end: result.end ?? '' }),
          cancelled: t('checkin.cancelled', lang),
        };
        setActionError(known[result.error ?? ''] ?? say('checkin.generic', instanceId));
        setProblemCode(result.error ?? `http ${res.status}`);
        if (known[result.error ?? '']) await mutate('/api/worker/checkin');
      }
    } catch (err: unknown) {
      if (err instanceof GeolocationDeniedError) {
        setOutside({ instanceId, action, kind: 'denied' });
      } else if (err instanceof NoSignalError) {
        setOutside({ instanceId, action, kind: 'nosignal' });
      } else if (!navigator.onLine || err instanceof TypeError) {
        // fetch() throws TypeError when there's no connection
        setOutside({ instanceId, action, kind: 'offline' });
      } else {
        setActionError(t('checkin.network', lang));
      }
    } finally {
      setBusy(null);
    }
  }

  // Message boxes sit above the cards; bring them into view when one opens.
  const anyPanel = !!(selfieFor || early || outside || actionError);
  useEffect(() => {
    if (anyPanel) window.scrollTo({ top: 0, behavior: 'smooth' });
  }, [anyPanel]);

  async function takeSelfie() {
    if (!selfieFor) return;
    // Opened straight from the tap, so the phone allows the camera.
    const captured = await captureSelfie();
    if (!captured) {
      setSelfieFor({ ...selfieFor, cancelled: true });
      return;
    }
    const { instanceId, action, reason, lat, lng } = selfieFor;
    setSelfieFor(null);
    await handleAction(instanceId, action, { lat, lng, reason, photo: await compressImage(captured) });
  }

  async function tellManager() {
    let pos: { lat?: number; lng?: number } = {};
    if (items.length === 0) {
      try { pos = await getPosition(); } catch { /* location is optional here */ }
    }
    const body = items.length === 0
      ? { kind: 'noshift', noneAhead: !upcoming.length, ...pos }
      : outside
        ? { instanceId: outside.instanceId, kind: outside.kind, lat: outside.lat, lng: outside.lng }
        : { instanceId: lastInstanceId, kind: 'other', problem: problemCode ? `${actionError} (${problemCode})` : actionError };
    if (!('instanceId' in body) && body.kind !== 'noshift') return;
    if ('instanceId' in body && !body.instanceId) return;
    setHelpState('sending');
    try {
      const res = await fetch('/api/checkin/help', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      setHelpState(res.ok ? 'sent' : 'failed');
    } catch {
      setHelpState('failed');
    }
  }

  // Who the buttons name and dial: the contact of the place the problem is about (its name and phone are
  // set per place in Admin → Places). Without one they keep the generic wording and the company manager number.
  function contactOf(instanceId?: string | null): { name: string; phone: string } {
    const item = items.find((it) => it.instance.id === instanceId);
    if (item) return { name: item.contactName, phone: item.contactPhone };
    const stale = (data?.stale ?? []).find((st) => st.instanceId === instanceId);
    if (stale) return { name: stale.contactName ?? '', phone: stale.contactPhone ?? '' };
    // No shift on screen: the contact of the place this worker guards.
    return { name: data?.siteContact?.name ?? '', phone: data?.siteContact?.phone ?? '' };
  }
  /** A text that sends the worker to "the manager" names the place's contact instead, when there is one. */
  const say = (key: NamedKey, instanceId?: string | null, params: Record<string, string> = {}) => {
    const { name } = contactOf(instanceId);
    return name ? tf(`${key}Named`, lang, { ...params, name }) : tf(key, lang, params);
  };
  const tellLabel = (instanceId?: string | null) => {
    const { name } = contactOf(instanceId);
    return name ? tf('checkin.tellNamed', lang, { name }) : t('checkin.tellManager', lang);
  };
  const callButton = (instanceId?: string | null) => {
    const c = contactOf(instanceId);
    const tel = (c.phone || data?.managerPhone || '').replace(/[^\d+]/g, '');
    if (!tel) return null;
    // The label only names the contact when their own number is the one dialled.
    const label = c.phone && c.name ? tf('checkin.callNamed', lang, { name: c.name }) : t('checkin.callManager', lang);
    return (
      <a href={`tel:${tel}`} className="block w-full rounded-lg border border-gray-300 bg-white px-4 py-3 text-center text-base font-medium text-gray-900">
        📞 {label}
        {c.phone && <span className="block text-gray-600" dir="ltr">{c.phone}</span>}
      </a>
    );
  };
  // The shift a general help button is about: where the last problem happened, else the open shift, else the first card.
  const focusInstanceId = outside?.instanceId ?? lastInstanceId ?? items.find(({ attendance }) => attendance?.status === 'open')?.instance.id ?? items[0]?.instance.id ?? null;

  async function report(instanceId: string, problem: string) {
    setReported((r) => ({ ...r, [instanceId]: 'sending' }));
    try {
      const res = await fetch('/api/checkin/help', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ instanceId, kind: 'other', problem }) });
      setReported((r) => ({ ...r, [instanceId]: res.ok ? 'sent' : 'failed' }));
    } catch {
      setReported((r) => ({ ...r, [instanceId]: 'failed' }));
    }
  }

  const reportButton = (instanceId: string, problem: string) => (
    <>
      {reported[instanceId] === 'sent' ? (
        <p className="font-medium text-green-700">{t('checkin.toldManager', lang)}</p>
      ) : (
        <button type="button" onClick={() => report(instanceId, problem)} disabled={reported[instanceId] === 'sending'}
          className="w-full rounded-lg bg-gray-900 px-4 py-3 text-base font-medium text-white disabled:opacity-50">
          {reported[instanceId] === 'sending' ? t('checkin.saving', lang) : tellLabel(instanceId)}
        </button>
      )}
      {reported[instanceId] === 'failed' && <p className="text-sm text-red-700">{t('checkin.network', lang)}</p>}
      {callButton(instanceId)}
    </>
  );

  // "Tell my manager" (+ "Call" when a number is set) — offered with every problem, so the worker is never stuck.
  const helpButtons = (
    <>
      {helpState === 'sent' ? (
        <p className="font-medium text-green-700">{t('checkin.toldManager', lang)}</p>
      ) : (
        <button type="button" onClick={tellManager} disabled={helpState === 'sending'}
          className="w-full rounded-lg bg-gray-900 px-4 py-3 text-base font-medium text-white disabled:opacity-50">
          {helpState === 'sending' ? t('checkin.saving', lang) : tellLabel(focusInstanceId)}
        </button>
      )}
      {helpState === 'failed' && <p className="text-sm text-red-700">{t('checkin.network', lang)}</p>}
      {callButton(focusInstanceId)}
    </>
  );

  // The next shift with everything needed to prepare for it, then the later ones, each opening its site page.
  const [next, ...later] = upcoming;
  const nextShift = next ? (
    <div className="space-y-3">
      <div className="rounded-xl border border-gray-200 bg-white p-4">
        <div className="text-sm font-medium uppercase tracking-wide text-gray-500">{t('checkin.nextShift', lang)}</div>
        <div className="mt-1 text-lg font-semibold text-gray-900">{fmtDay(next.date, lang)}</div>
        <div className="text-gray-700"><bdi>{next.location}</bdi> · <span dir="ltr">{next.start}–{next.end}</span></div>
        {next.role && <div className="text-gray-700"><bdi>{next.role}</bdi></div>}
        {next.arriveEarlyMins > 0 && (
          <div className="mt-1 font-medium text-sky-800">⏰ {tf('checkin.arriveEarly', lang, { mins: next.arriveEarlyMins, time: minusMinutes(next.start, next.arriveEarlyMins) })}</div>
        )}
        <ShiftInfo info={next} lang={lang} />
        <SiteLink instanceId={next.instanceId} lang={lang} />
      </div>
      {later.length > 0 && (
        <details className="rounded-xl border border-gray-200 bg-white p-4">
          <summary className="cursor-pointer text-base font-medium text-gray-900">{t('checkin.laterShifts', lang)} ({later.length})</summary>
          <ul className="mt-2 divide-y divide-gray-100">
            {later.map((sh) => (
              <li key={sh.instanceId}>
                <Link href={`/app/checkin/site/${encodeURIComponent(sh.instanceId)}`} className="block py-3">
                  <span className="block font-medium text-gray-900">{fmtDay(sh.date, lang)} · <span dir="ltr">{sh.start}–{sh.end}</span></span>
                  <span className="text-blue-700 underline"><bdi>{sh.location}</bdi></span>
                </Link>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  ) : null;

  if (!data || !hydrated) {
    return (
      <main className="mx-auto max-w-md p-5" aria-busy="true" aria-live="polite">
        <div className="animate-pulse space-y-4">
          <div className="h-6 w-1/2 rounded bg-gray-200" />
          <div className="h-4 w-1/3 rounded bg-gray-200" />
          <div className="space-y-2">
            <div className="h-20 rounded-lg bg-gray-200" />
            <div className="h-16 rounded-lg bg-gray-200" />
          </div>
        </div>
      </main>
    );
  }

  const openInstanceId = items.find(({ attendance }) => attendance?.status === 'open')?.instance.id ?? null;

  return (
    <main className="mx-auto max-w-md p-5">
      {process.env.NODE_ENV !== 'production' && <DebugGeoPanel site={items[0]?.site ?? null} />}
      <h1 className="text-xl font-semibold">{t('checkin.title', lang)}</h1>
      <p className="mt-1 text-gray-500">{fmtDay(data.today, lang)}</p>
      {/* Old shifts still checked in: shown whatever today looks like. */}
      <div className="mt-6 space-y-3 empty:hidden">
        {(data.stale ?? []).map((st) => (
          <div key={st.instanceId} className="space-y-3 rounded-xl border border-amber-300 bg-amber-50 p-4">
            <p className="text-amber-900">{say('checkin.stale', st.instanceId, { date: fmtShortDate(st.date), location: st.location || '—' })}</p>
            {reportButton(st.instanceId, `Не отметил(а) уход: ${st.date} ${st.location}`)}
          </div>
        ))}
      </div>
      <div className="mt-6 space-y-3 empty:hidden">
        {(fromReminder || !data.currentShift ? data.tomorrow ?? [] : []).map((sh) => (
          <TomorrowCard key={sh.instanceId} shift={sh} lang={lang} onAnswered={() => void mutate('/api/worker/checkin')} />
        ))}
      </div>
      <div className="mt-6">
        {items.length === 0 ? (
          <div className="space-y-4">
            <p className="text-lg text-gray-800">{t('checkin.empty', lang)}</p>
            {nextShift ?? <p className="text-gray-700">{t('checkin.noUpcoming', lang)}</p>}
            {/* The stale-shift card above already has the manager buttons: show them once. */}
            {!data.stale?.length && (
              <div className="space-y-3 rounded-xl border border-gray-200 bg-white p-4">
                <p className="text-gray-700">{say(next ? 'checkin.noShiftHelp' : 'checkin.noShiftsHelp')}</p>
                {helpButtons}
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-4">
            <p className="text-sm text-gray-500">{t('checkin.hi', lang)} {workerName}</p>

            {openInstanceId && <GeoPoller instanceId={openInstanceId} lang={lang} onZone={(inZone) => setOffsite(!inZone)} />}

            {geofenceWarning && (
              <div className="rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-800">
                {geofenceWarning}
              </div>
            )}
            {actionError && (
              <div className="space-y-3 rounded-xl border border-red-300 bg-red-50 p-4">
                <p className="text-red-800">{actionError}</p>
                {lastInstanceId && helpButtons}
              </div>
            )}

            {selfieFor && (
              <div className="space-y-3 rounded-xl border border-sky-300 bg-sky-50 p-4">
                <p className="text-sky-900">{t(selfieFor.action === 'in' ? 'checkin.selfieStartWhy' : 'checkin.selfieEndWhy', lang)}</p>
                {selfieFor.cancelled && <p className="font-medium text-red-700">{t('checkin.selfieCancelled', lang)}</p>}
                <button type="button" onClick={takeSelfie}
                  className="w-full rounded-lg bg-gray-900 px-4 py-3 text-base font-medium text-white">
                  📷 {t('checkin.openCamera', lang)}
                </button>
                <button type="button" onClick={() => setSelfieFor(null)}
                  className="w-full rounded-lg border border-gray-300 bg-white px-4 py-3 text-base font-medium text-gray-900">
                  {t('common.cancel', lang)}
                </button>
              </div>
            )}

            {early && (
              <div className="space-y-3 rounded-xl border border-amber-300 bg-amber-50 p-4">
                <p className="text-amber-900">{tf('checkin.earlyConfirm', lang, { end: early.end })}</p>
                <p className="font-medium text-amber-900">{t('checkin.earlyWhy', lang)}</p>
                {(['sick', 'released', 'other'] as const).map((reason) => (
                  <button key={reason} type="button" disabled={busy !== null}
                    onClick={() => handleAction(early.instanceId, 'out', { ...early, reason })}
                    className="w-full rounded-lg bg-gray-900 px-4 py-3 text-base font-medium text-white disabled:opacity-50">
                    {t(`checkin.reason.${reason}`, lang)}
                  </button>
                ))}
                <button type="button" onClick={() => setEarly(null)}
                  className="w-full rounded-lg border border-gray-300 bg-white px-4 py-3 text-base font-medium text-gray-900">
                  {t('checkin.earlyNo', lang)}
                </button>
              </div>
            )}

            {outside && (
              <div className="space-y-3 rounded-xl border border-red-300 bg-red-50 p-4">
                <p className="text-red-800">{outside.kind === 'zone' ? say('checkin.outsideBlocked', outside.instanceId) : t(outside.kind === 'denied' ? 'checkin.geoDenied' : outside.kind === 'offline' ? 'checkin.offline' : 'checkin.noSignal', lang)}</p>
                {outside.kind === 'denied' && <p className="text-sm text-red-800">{t('checkin.geoDeniedHow', lang)}</p>}
                {outside.kind !== 'zone' && (
                  <button type="button" disabled={busy !== null} onClick={() => handleAction(outside.instanceId, outside.action)}
                    className="w-full rounded-lg border-2 border-gray-900 bg-white px-4 py-3 text-base font-medium text-gray-900 disabled:opacity-50">
                    {busy ? t('checkin.saving', lang) : t('checkin.retry', lang)}
                  </button>
                )}
                {outside.kind === 'offline' ? callButton(outside.instanceId) : helpButtons}
              </div>
            )}

            {offsite && openInstanceId && (
              <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-amber-900">{t('checkin.offsite', lang)}</div>
            )}


            <input ref={fileRef} type="file" accept="image/*" capture="user" className="hidden" />

            <ul className="space-y-3">
              {items.map((item, index) => {
                const { instance, attendance, role, arriveEarlyMins, startAt, endAt, graceMins, selfieStart, selfieEnd } = item;
                const isOpen = attendance?.status === 'open';
                const isClosed = attendance?.status === 'closed' || attendance?.status === 'corrected';
                const isCancelled = instance.status === 'cancelled' && !attendance;
                const isMissed = !attendance && !isCancelled && Date.now() > Date.parse(endAt);
                const busyKey = instance.id + (isOpen ? ':out' : ':in');
                const isBusy = busy === busyKey;
                const isPrimary = index === 0;
                const lateMins = attendance?.checkInAt ? Math.floor((Date.parse(attendance.checkInAt) - Date.parse(startAt)) / 60000) : 0;

                return (
                  <li
                    key={instance.id}
                    className={`rounded-xl bg-white p-4 ${isPrimary ? 'border-2 border-gray-900' : 'border border-gray-200'}`}
                  >
                    <div className="flex items-baseline justify-between gap-3">
                      <div className="min-w-0 text-lg font-semibold text-gray-900">{instance.location}</div>
                      <div className="shrink-0 text-right font-medium tabular-nums text-gray-700">
                        {instance.start}{instance.date !== data.today && <span className="text-sm font-normal text-gray-500"> {t('checkin.yesterday', lang)}</span>}
                        –{instance.end}{instance.date === data.today && instance.end < instance.start && <span className="text-sm font-normal text-gray-500"> {t('checkin.tomorrow', lang)}</span>}
                      </div>
                    </div>
                    {role && <div className="mt-1 font-medium text-gray-800">{role}</div>}
                    {arriveEarlyMins > 0 && !attendance && !isCancelled && !isMissed && (
                      <div className="mt-1 font-medium text-sky-800">⏰ {tf('checkin.arriveEarly', lang, { mins: arriveEarlyMins, time: minusMinutes(instance.start, arriveEarlyMins) })}</div>
                    )}
                    {((!attendance && selfieStart) || (isOpen && selfieEnd)) && (
                      <div className="mt-1 text-gray-600">📷 {t(isOpen ? 'checkin.selfieEndHint' : 'checkin.selfieStartHint', lang)}</div>
                    )}
                    {isOpen && attendance?.checkInAt && (
                      <div className="mt-2 font-medium text-green-700">
                        {t('checkin.checkedInAt', lang)} {formatTime(attendance.checkInAt, data.tz)}
                      </div>
                    )}
                    {lateMins > graceMins && (
                      <div className="font-medium text-amber-700">{tf('checkin.late', lang, { time: fmtHours(lateMins / 60, lang) })}</div>
                    )}
                    {isOpen && attendance?.checkInAt && attendance.checkInAt < startAt && (
                      <div className="text-gray-600">{tf('checkin.paidFrom', lang, { start: instance.start })}</div>
                    )}
                    {isClosed && attendance?.checkInAt && attendance?.checkOutAt && (
                      <div className="mt-2 font-medium text-green-700">{t('checkin.finished', lang)}</div>
                    )}
                    {isClosed && attendance?.checkInAt && attendance?.checkOutAt && (
                      <div className="mt-1 text-gray-600 tabular-nums">
                        {formatTime(attendance.checkInAt, data.tz)}–{formatTime(attendance.checkOutAt, data.tz)}{attendance.hours ? ` · ${fmtHours(attendance.hours, lang)}` : ''}
                      </div>
                    )}
                    {isCancelled && <p className="mt-3 font-medium text-gray-500">{t('checkin.cancelled', lang)}</p>}
                    {isMissed && (
                      <div className="mt-3 space-y-3">
                        <p className="text-red-800">{say('checkin.missedShift', instance.id, { end: instance.end })}</p>
                        {reportButton(instance.id, `Смена прошла без отметки: ${instance.date} ${instance.start}–${instance.end}`)}
                      </div>
                    )}
                    {!isClosed && !isCancelled && !isMissed && !isOpen && openInstanceId && (
                      <p className="mt-4 rounded-lg bg-gray-100 px-4 py-3 text-center text-gray-600">
                        {tf('checkin.finishOtherFirst', lang, { location: items.find((it) => it.instance.id === openInstanceId)?.instance.location ?? '' })}
                      </p>
                    )}
                    {!isClosed && !isCancelled && !isMissed && (isOpen || !openInstanceId) && <button
                      disabled={isBusy}
                      onClick={() => handleAction(instance.id, isOpen ? 'out' : 'in')}
                      className={`mt-4 w-full rounded-lg px-5 py-3.5 text-lg font-semibold disabled:opacity-50 ${isOpen ? 'border-2 border-gray-900 bg-white text-gray-900' : 'bg-gray-900 text-white'}`}
                    >
                      {isBusy ? t('checkin.saving', lang) : t(isOpen ? 'checkin.end' : 'checkin.start', lang)}
                    </button>}
                    {!isCancelled && !isClosed && <ShiftInfo info={item} lang={lang} />}
                    {!isCancelled && <SiteLink instanceId={instance.id} lang={lang} />}
                  </li>
                );
              })}
            </ul>
            {nextShift}
          </div>
        )}
      </div>
    </main>
  );
}

// ── Helpers ────────────────────────────────────────────────────────────────────

class GeolocationDeniedError extends Error {}
class NoSignalError extends Error {}

function locate(highAccuracy: boolean): Promise<{ lat: number; lng: number }> {
  return new Promise((resolve, reject) => {
    navigator.geolocation.getCurrentPosition(
      (pos) => resolve({ lat: pos.coords.latitude, lng: pos.coords.longitude }),
      (err) => reject(err.code === err.PERMISSION_DENIED ? new GeolocationDeniedError('Permission denied') : new NoSignalError(err.message)),
      highAccuracy
        ? { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 } // fresh GPS fix
        : { enableHighAccuracy: false, timeout: 15000, maximumAge: 60000 }, // Wi-Fi/cell: works indoors
    );
  });
}

/** GPS first; indoors GPS often times out, so fall back to the coarser Wi-Fi/cell position. */
async function getPosition(): Promise<{ lat: number; lng: number }> {
  if (!navigator.geolocation) throw new GeolocationDeniedError('Geolocation not supported');
  try {
    return await locate(true);
  } catch (err) {
    if (err instanceof GeolocationDeniedError) throw err;
    return locate(false);
  }
}

/** Straight-line distance in metres (the server makes the real zone decision). */
function distanceM(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const rad = Math.PI / 180;
  const a = Math.sin(((lat2 - lat1) * rad) / 2) ** 2 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(((lng2 - lng1) * rad) / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.sqrt(a));
}

/** 2026-06-29 → 29.06 */
function fmtShortDate(iso: string): string {
  const m = iso.match(/^\d{4}-(\d{2})-(\d{2})$/);
  return m ? `${m[2]}.${m[1]}` : iso;
}

function formatTime(iso: string, tz: string): string {
  try {
    return new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: tz }).format(new Date(iso));
  } catch {
    return iso;
  }
}
