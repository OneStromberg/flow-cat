'use client';

import { useEffect, useState } from 'react';

/**
 * DEV ONLY (never rendered in production builds): fakes the phone's location so every
 * check-in case can be tried from a desk. Replaces navigator.geolocation for this tab.
 */
type Mode = 'real' | 'denied' | 'nosignal' | 'atSite' | 'farAway';
const MODES: { value: Mode; label: string }[] = [
  { value: 'real', label: 'Real browser location' },
  { value: 'denied', label: 'Location permission denied' },
  { value: 'nosignal', label: 'No GPS signal (timeout)' },
  { value: 'atSite', label: 'At the site' },
  { value: 'farAway', label: '~300 m from the site' },
];
const KEY = 'debugGeoMode';
type Site = { lat: number; lng: number; radiusM: number } | null;

export function DebugGeoPanel({ site, onChange }: { site: Site; onChange?: () => void }) {
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<Mode>('real');

  useEffect(() => { setMode((localStorage.getItem(KEY) as Mode) || 'real'); }, []);

  useEffect(() => {
    const real = (navigator as Navigator & { __realGeo?: Geolocation }).__realGeo ?? navigator.geolocation;
    (navigator as Navigator & { __realGeo?: Geolocation }).__realGeo = real;
    if (mode === 'real') {
      Object.defineProperty(navigator, 'geolocation', { configurable: true, value: real });
      return;
    }
    const err = (code: 1 | 3) => ({ code, message: code === 1 ? 'denied' : 'timeout', PERMISSION_DENIED: 1, POSITION_UNAVAILABLE: 2, TIMEOUT: 3 });
    // No site coordinates → fall back to central Tel Aviv so the position is still "somewhere".
    const base = site ?? { lat: 32.0853, lng: 34.7818, radiusM: 100 };
    const coords = mode === 'farAway' ? { latitude: base.lat + 0.0027, longitude: base.lng } : { latitude: base.lat, longitude: base.lng };
    const fake = {
      getCurrentPosition(ok: PositionCallback, fail?: PositionErrorCallback | null) {
        setTimeout(() => {
          if (mode === 'denied') fail?.(err(1) as GeolocationPositionError);
          else if (mode === 'nosignal') fail?.(err(3) as GeolocationPositionError);
          else ok({ coords: { ...coords, accuracy: 10 }, timestamp: Date.now() } as GeolocationPosition);
        }, 400);
      },
      watchPosition(ok: PositionCallback, fail?: PositionErrorCallback | null) { fake.getCurrentPosition(ok, fail); return 0; },
      clearWatch: () => {},
    };
    Object.defineProperty(navigator, 'geolocation', { configurable: true, value: fake });
    onChange?.();
  }, [mode, site, onChange]);

  const choose = (m: Mode) => { localStorage.setItem(KEY, m); setMode(m); setOpen(false); };

  return (
    <div className="fixed right-3 top-3 z-50 text-sm" style={{ fontSize: 14 }}>
      <button type="button" onClick={() => setOpen((o) => !o)}
        className={`rounded-full px-3 py-1.5 font-medium shadow ${mode === 'real' ? 'bg-white text-gray-700' : 'bg-amber-400 text-gray-900'}`}>
        🐞 {MODES.find((m) => m.value === mode)?.label}
      </button>
      {open && (
        <div className="mt-2 w-64 rounded-xl border border-gray-200 bg-white p-2 shadow-lg">
          <p className="px-2 pb-1 text-xs text-gray-500">Fake location (dev only){site ? ` · zone ${site.radiusM} m` : ' · this place has no coordinates'}</p>
          {MODES.map((m) => (
            <button key={m.value} type="button" onClick={() => choose(m.value)}
              className={`block w-full rounded-lg px-2 py-2 text-left ${m.value === mode ? 'bg-gray-900 text-white' : 'hover:bg-gray-50'}`}>
              {m.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
