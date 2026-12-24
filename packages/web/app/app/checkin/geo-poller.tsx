'use client';

import { useEffect } from 'react';
import { t, type Lang } from '../../../lib/i18n/strings';

// ponytail: foreground-only; browsers can't poll GPS in the background — timers pause when the tab is suspended.
export function GeoPoller({ instanceId, lang, onZone, url = '/api/geo/ping' }: { instanceId: string; lang: Lang; onZone?: (inZone: boolean) => void; url?: string }) {
  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    function schedule(ms: number) {
      if (!cancelled) timer = setTimeout(poll, ms);
    }

    function poll() {
      if (cancelled || !navigator.geolocation) return;
      navigator.geolocation.getCurrentPosition(
        async (pos) => {
          if (cancelled) return;
          let nextPollMs = 1_800_000;
          try {
            const res = await fetch(url, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                instanceId,
                lat: pos.coords.latitude,
                lng: pos.coords.longitude,
              }),
            });
            const data = await res.json().catch(() => ({}));
            if (typeof data?.inZone === 'boolean') onZone?.(data.inZone);
            if (typeof data?.nextPollMs === 'number' && data.nextPollMs > 0) {
              nextPollMs = data.nextPollMs;
            }
          } catch {
            /* keep default cadence */
          }
          schedule(nextPollMs);
        },
        (err: GeolocationPositionError) => {
          if (cancelled) return;
          // Stop only on real permission denial; transient TIMEOUT / POSITION_UNAVAILABLE → keep trying at default cadence.
          if (err.code !== err.PERMISSION_DENIED) schedule(1_800_000);
        },
        { enableHighAccuracy: true, timeout: 20_000, maximumAge: 60_000 },
      );
    }

    timer = setTimeout(poll, 5_000); // first poll shortly after mount

    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [instanceId, url]);

  return <p className="mt-2 text-sm text-gray-500">{t('checkin.geoOn', lang)}</p>;
}
