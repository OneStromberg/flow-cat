/// <reference lib="webworker" />
// FlowCat service worker (Serwist source). Compiled by @serwist/next at build
// time into public/sw.js with the hashed precache manifest injected as
// `self.__SW_MANIFEST`. This file runs in a ServiceWorker scope, not the DOM —
// the triple-slash lib ref above + the `self` cast below give it the right
// globals while keeping the main app typecheck (lib: dom) clean.
import { defaultCache } from '@serwist/next/worker';
import type { PrecacheEntry, SerwistGlobalConfig } from 'serwist';
import { Serwist } from 'serwist';

declare global {
  interface WorkerGlobalScope extends SerwistGlobalConfig {
    // Injected by @serwist/next at build time: the hashed app-shell precache list.
    __SW_MANIFEST: (PrecacheEntry | string)[] | undefined;
  }
}

declare const self: ServiceWorkerGlobalScope & typeof globalThis;

const serwist = new Serwist({
  precacheEntries: self.__SW_MANIFEST,
  skipWaiting: true,
  clientsClaim: true,
  navigationPreload: true,
  runtimeCaching: defaultCache,
  fallbacks: {
    entries: [
      {
        // Navigation offline fallback — served when a document request can't be
        // fulfilled from network or cache. `/~offline` is precached.
        url: '/~offline',
        matcher: ({ request }) => request.destination === 'document',
      },
    ],
  },
});

serwist.addEventListeners();

// Additive raw push handlers — Serwist's addEventListeners() above only wires
// precache/runtime-caching/offline-fallback machinery; it does not touch
// 'push' or 'notificationclick', so these listeners are registered
// independently and do not interfere with the Serwist setup.
interface Confirm { instanceId: string; yes: string; no: string; doneYes: string; doneNo: string }
interface PushPayload {
  title?: string;
  body?: string;
  url?: string;
  /** Tomorrow-shift reminder: Yes/No buttons (Android/desktop; iOS shows none and a tap opens the app). */
  confirm?: Confirm;
}

async function openUrl(url: string) {
  const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
  for (const c of all) {
    if (c.url.includes(url) && 'focus' in c) return c.focus();
  }
  if (self.clients.openWindow) await self.clients.openWindow(url);
}

self.addEventListener('push', (event: PushEvent) => {
  let payload: PushPayload = {};
  try {
    payload = event.data ? (event.data.json() as PushPayload) : {};
  } catch {
    payload = {};
  }
  const title = payload.title ?? 'FlowCat';
  const body = payload.body ?? 'You have a new notification';
  const url = payload.url ?? '/';
  const c = payload.confirm;
  const options: NotificationOptions & { actions?: { action: string; title: string }[] } = {
    body,
    icon: '/icon-192.png',
    badge: '/icon-192.png',
    data: { url, confirm: c },
  };
  if (c) {
    options.actions = [{ action: 'yes', title: c.yes }, { action: 'no', title: c.no }];
    options.tag = `confirm-${c.instanceId}`;
    options.requireInteraction = true;
  }
  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', (event: NotificationEvent) => {
  event.notification.close();
  const data = (event.notification.data ?? {}) as { url?: string; confirm?: Confirm };
  const url = data.url || '/';
  const c = data.confirm;
  const answer = event.action === 'yes' || event.action === 'no' ? event.action : null;
  if (!c || !answer) {
    event.waitUntil(openUrl(url));
    return;
  }
  // Yes/No pressed: send the answer without opening the app; if that fails (logged out, offline), open the tomorrow card.
  event.waitUntil(
    (async () => {
      const res = await fetch('/api/shift/confirm', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ instanceId: c.instanceId, answer }),
      }).catch(() => null);
      if (!res?.ok) return openUrl(url);
      await self.registration.showNotification(event.notification.title, {
        body: answer === 'yes' ? c.doneYes : c.doneNo,
        icon: '/icon-192.png',
        badge: '/icon-192.png',
        tag: `confirm-${c.instanceId}`,
        data: { url },
      });
    })(),
  );
});
