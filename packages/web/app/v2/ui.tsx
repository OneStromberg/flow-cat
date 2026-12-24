'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { clearClientCache } from '../../lib/clear-client-cache';

const PATHS = {
  clock: 'M12 7v5l3.5 2M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0z',
  cal: 'M3.500 10h17M8 2.800v4M16 2.800v4M6.500 5h11a3 3 0 0 1 3 3v9.500a3 3 0 0 1-3 3h-11a3 3 0 0 1-3-3V8a3 3 0 0 1 3-3z',
  user: 'M16 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0zM4.500 20.500c.8-4 3.700-6 7.500-6s6.700 2 7.500 6',
  team: 'M12.500 8.500a3.500 3.500 0 1 1-7 0 3.500 3.500 0 0 1 7 0zM2.500 19.500c.6-3.500 3-5.200 6.500-5.200s5.900 1.700 6.500 5.200M16 5.300a3.500 3.500 0 0 1 0 6.400M18.200 14.800c1.900.7 3 2.300 3.300 4.700',
  today: 'M2.500 12h4l3-7.500 5 15 3-7.500h4',
  wallet: 'M6 6h12a3 3 0 0 1 3 3v7.500a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3V9a3 3 0 0 1 3-3zM3 10.500h18M7 15.500h4',
  phone: 'M6.500 3.500h2.600l1.700 4.300-2.200 1.700a12 12 0 0 0 5.900 5.900l1.700-2.200 4.300 1.700v2.600a3 3 0 0 1-3.200 3A16.500 16.500 0 0 1 3.500 6.700a3 3 0 0 1 3-3.200z',
  msg: 'M4 5.500h16v11H10l-4.500 3.500v-3.500H4z',
  pin: 'M12 21.500s7-6.200 7-11.700a7 7 0 1 0-14 0c0 5.500 7 11.700 7 11.700zM14.500 9.800a2.500 2.500 0 1 1-5 0 2.500 2.500 0 0 1 5 0z',
  route: 'M20.500 3.500 3.500 10.700l7 2.800 2.800 7z',
  info: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0zM12 11v5.500M12 7.500v.1',
  check: 'm4.500 12.500 5 5 10-11',
  alert: 'M12 3.500 22 20.500H2zM12 10v4.500M12 17.500v.1',
  swap: 'M7 4 3.500 7.500 7 11M3.500 7.500H17M17 13l3.500 3.500L17 20M20.500 16.500H7',
  cam: 'M3 8h4l2-3h6l2 3h4v11.500H3zM15.700 13.500a3.700 3.700 0 1 1-7.400 0 3.700 3.700 0 0 1 7.400 0z',
  play: 'M8 5v14l11-7z',
  chev: 'm9 5 7 7-7 7',
  plus: 'M12 5v14M5 12h14',
  search: 'M18 11a7 7 0 1 1-14 0 7 7 0 0 1 14 0zM16.500 16.500l4 4',
  trash: 'M4.500 6.500h15M9.500 6.500V4h5v2.500M6.500 6.500l1 14h9l1-14',
  edit: 'M4 20l1-4.500L16.500 4 20 7.500 8.500 19z',
  down: 'M12 3.500V15M7.500 10.500 12 15l4.500-4.500M4 16v4.500h16V16',
  site: 'M4 20.500V6l8-3 8 3v14.500zM9.500 20.500V15h5v5.500M8.500 9.500h.1M15.500 9.500h.1',
  gear: 'M4 7h9M17 7h3M4 17h3M11 17h9M17 7a2 2 0 1 1-4 0 2 2 0 0 1 4 0zM11 17a2 2 0 1 1-4 0 2 2 0 0 1 4 0z',
} as const;
export type IconName = keyof typeof PATHS;

export const Icon = ({ name }: { name: IconName }) => (
  <svg className={`i i-${name}`} viewBox="0 0 24 24" aria-hidden="true"><path d={PATHS[name]} /></svg>
);

/** The cat shows the state: resting when there is nothing to do, wide awake when something is wrong. */
export function Cat({ mood = 'open', fill = 'rgb(6 12 45 / .42)', eye = '#FFD25E' }: { mood?: 'open' | 'rest' | 'wide'; fill?: string; eye?: string }) {
  return (
    <svg className="cat" viewBox="0 0 104 92" aria-hidden="true">
      <path fill={fill} d="M8 92V36L13 9q1-6 6-2l17 14q16-4 32 0L85 7q5-4 6 2l5 27v56z" />
      {mood === 'rest'
        ? <path d="M27 54q9 9 18 0M59 54q9 9 18 0" fill="none" stroke={eye} strokeWidth="5" strokeLinecap="round" />
        : [36, 68].map((x) => (
          <g key={x}>
            <ellipse cx={x} cy="52" rx={mood === 'wide' ? 12 : 10} ry={mood === 'wide' ? 13 : 10} fill={eye} />
            <ellipse cx={x} cy="52" rx={mood === 'wide' ? 5 : 2.6} ry="8" fill="#12172B" />
          </g>
        ))}
    </svg>
  );
}

/** A bottom sheet on a phone, a side panel on a computer. Mount it to open it. */
export function Sheet({ title, onClose, children }: { title: ReactNode; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
  }, []);
  return (
    <dialog ref={ref} className="sheet" onClose={onClose} onClick={(e) => {
      // The dialog's own padding and gaps count as the dialog too: close only for a tap outside its box.
      const box = e.currentTarget.getBoundingClientRect();
      const outside = e.clientX < box.left || e.clientX > box.right || e.clientY < box.top || e.clientY > box.bottom;
      if (e.target === e.currentTarget && outside) onClose();
    }}>
      <h2 tabIndex={-1} autoFocus>{title}</h2>
      {children}
    </dialog>
  );
}

/** Logs out like the current app does, and comes back to /v2 after the next login. */
export function LogOut({ label }: { label: string }) {
  const [busy, setBusy] = useState(false);
  return (
    <button type="button" className="btn out" disabled={busy} onClick={async () => {
      setBusy(true);
      try {
        await fetch('/api/logout', { method: 'POST' });
        await clearClientCache();
        window.location.href = '/login?next=/v2';
      } catch { setBusy(false); } // no connection: still logged in
    }}>{label}</button>
  );
}

export const telHref = (phone: string): string => `tel:${phone.replace(/[^\d+]/g, '')}`;
