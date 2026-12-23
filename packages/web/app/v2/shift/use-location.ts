'use client';

import { useCallback, useEffect, useState } from 'react';
import type { Loc } from '../../../lib/v2/guard-state';

type Fix = Extract<Loc, { kind: 'fix' }>;
const toFix = (p: GeolocationPosition): Fix => ({ kind: 'fix', lat: p.coords.latitude, lng: p.coords.longitude, at: Date.now() });
/** GPS often fails indoors; Wi-Fi and cell towers still give a usable position. */
const COARSE: PositionOptions = { enableHighAccuracy: false, timeout: 15_000, maximumAge: 60_000 };

export class NoPosition extends Error {
  constructor(readonly kind: 'denied' | 'nosignal') { super(kind); }
}

/**
 * Follows the phone while `active`, so the button is right before anyone taps it.
 * Starts by itself when location is already allowed; otherwise waits for `locate()`, a tap that explains why.
 */
export function useLocation(active: boolean): { loc: Loc; locate: () => void; fresh: () => Promise<Fix> } {
  const [loc, setLoc] = useState<Loc>({ kind: 'ask' });
  const [run, setRun] = useState(0); // 0 = not started; each tap restarts the watch

  useEffect(() => {
    if (!active || run) return;
    if (!navigator.geolocation) return setLoc({ kind: 'denied' });
    let gone = false;
    // Older Safari has no permissions API: it stays on "ask" until the tap.
    navigator.permissions?.query({ name: 'geolocation' }).then((p) => {
      if (gone) return;
      if (p.state === 'granted') setRun(1);
      if (p.state === 'denied') setLoc({ kind: 'denied' });
    }).catch(() => {});
    return () => { gone = true; };
  }, [active, run]);

  useEffect(() => {
    if (!active || !run || !navigator.geolocation) return;
    let gone = false;
    const set = (next: Loc) => { if (!gone) setLoc((now) => (next.kind !== 'fix' && next.kind !== 'denied' && now.kind === 'fix' ? now : next)); };
    set({ kind: 'checking' });
    const id = navigator.geolocation.watchPosition((p) => set(toFix(p)), (err) => {
      if (err.code === err.PERMISSION_DENIED) return set({ kind: 'denied' });
      navigator.geolocation.getCurrentPosition((p) => set(toFix(p)), (e) => set({ kind: e.code === e.PERMISSION_DENIED ? 'denied' : 'nosignal' }), COARSE);
    }, { enableHighAccuracy: true, timeout: 10_000, maximumAge: 5_000 });
    // Phones pause the watch in the background: start again when the app comes back.
    const back = () => { if (document.visibilityState === 'visible') setRun((n) => n + 1); };
    document.addEventListener('visibilitychange', back);
    return () => { gone = true; navigator.geolocation.clearWatch(id); document.removeEventListener('visibilitychange', back); };
  }, [active, run]);

  const locate = useCallback(() => { setLoc({ kind: 'checking' }); setRun((n) => n + 1); }, []);

  /** The position to send with a check-in: a new one, or the last one if it is under two minutes old. */
  const fresh = useCallback(async (): Promise<Fix> => {
    if (!navigator.geolocation) throw new NoPosition('denied');
    const read = (o: PositionOptions) => new Promise<Fix>((res, rej) => navigator.geolocation.getCurrentPosition(
      (p) => res(toFix(p)), (e) => rej(new NoPosition(e.code === e.PERMISSION_DENIED ? 'denied' : 'nosignal')), o));
    try {
      return await read({ enableHighAccuracy: true, timeout: 10_000, maximumAge: 15_000 });
    } catch (e) {
      if (e instanceof NoPosition && e.kind === 'denied') throw e;
      if (loc.kind === 'fix' && Date.now() - loc.at < 120_000) return loc;
      return read(COARSE);
    }
  }, [loc]);

  return { loc, locate, fresh };
}
