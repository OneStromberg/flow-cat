'use client';

import { useCallback, useEffect, useId, useState, type ReactNode } from 'react';
import useSWR from 'swr';
import { swrFetcher, UnauthorizedError } from '../../lib/swr-fetcher';
import type { Slot } from '../../lib/v2/today';
import { typeTime } from '../../lib/v2/time';
import { Icon, Sheet, telHref, type IconName } from './ui';

// ── Words and numbers on managers' screens ──
/** An untidy stored date is shown as it is: it must not take the whole screen down. */
const fmt = (iso: string, o: Intl.DateTimeFormatOptions) => {
  const d = new Date(`${iso.slice(0, 10)}T12:00:00Z`);
  return Number.isNaN(d.getTime()) ? iso : new Intl.DateTimeFormat('en-GB', { ...o, timeZone: 'UTC' }).format(d);
};
export const day = (iso: string) => fmt(iso, { day: 'numeric', month: 'short' });
export const weekDay = (iso: string) => fmt(iso, { weekday: 'short' });
export const longDay = (iso: string) => fmt(iso, { weekday: 'long', day: 'numeric', month: 'short' });
export const shortDay = (iso: string) => `${weekDay(iso)} ${day(iso)}`;
export const days = (from: string, to: string) => (from === to ? day(from) : from.slice(0, 7) === to.slice(0, 7) ? `${Number(from.slice(8))}–${day(to)}` : `${day(from)} – ${day(to)}`);
export const lateText = (mins: number) => (mins < 60 ? `${mins} min late` : `${Math.floor(mins / 60)} h ${mins % 60} min late`);
export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
export const callTo = (phone: string) => telHref(`+${phone.replace(/\D/g, '').replace(/^0/, '972')}`);
export const localPhone = (p: string) => (/^972\d{8,9}$/.test(p) ? `0${p.slice(3, 5)}-${p.slice(5)}` : p);
/** Hebrew names first, then Latin, then Cyrillic: the order the app uses in its lists. */
const rank = (s: string) => (/^[^\p{L}]*[\u0590-\u05FF]/u.test(s) ? 0 : /^[^\p{L}]*[\u0400-\u04FF]/u.test(s) ? 2 : 1);
export const byName = (a: string, b: string) => rank(a) - rank(b) || a.localeCompare(b, 'he');
export const matches = (query: string, ...text: string[]) => query.trim().toLowerCase().split(/\s+/).every((w) => text.join(' ').toLowerCase().includes(w));

// ── Server ──
export interface Reply { ok: boolean; error: string; status: number; [key: string]: unknown }
/** Sends JSON and always comes back with something to show. */
export async function post(url: string, body: unknown): Promise<Reply> {
  try {
    const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    if (res.status === 401) window.location.href = '/login?next=/v2';
    const data = await res.json().catch(() => ({})) as Record<string, unknown>;
    const errors = data.errors && typeof data.errors === 'object' ? Object.values(data.errors as Record<string, string>).join('. ') : '';
    return { ...data, ok: res.ok, status: res.status, error: res.ok ? '' : errors || (typeof data.error === 'string' ? data.error : '') || 'Not saved. Try again.' };
  } catch {
    return { ok: false, status: 0, error: 'No connection. Nothing was saved.' };
  }
}
export function useServer<T>(url: string | null, first?: T) {
  return useSWR<T>(url, swrFetcher, {
    fallbackData: first, keepPreviousData: true,
    onError: (e) => { if (e instanceof UnauthorizedError) window.location.href = '/login?next=/v2'; },
  });
}

// ── Small parts ──
export const Pill = ({ look = '', icon, children }: { look?: string; icon?: IconName; children: ReactNode }) => <span className={`pill ${look}`}>{icon && <Icon name={icon} />}{children}</span>;
export function StatePill({ slot }: { slot: Slot }) {
  switch (slot.state) {
    case 'on': return <Pill look="ok" icon="check">In {slot.time}</Pill>;
    case 'done': return <Pill look="ok" icon="check">Done</Pill>;
    case 'late': return <Pill look={slot.mins > 15 ? 'now' : 'next'} icon="clock">{lateText(slot.mins)}</Pill>;
    case 'open': return <Pill look="next" icon="user">Needs a guard</Pill>;
    case 'coming': return <Pill look="next">On the way</Pill>;
    case 'overdue': return <Pill look="next" icon="alert">No check-out</Pill>;
    case 'missed': return <Pill look="next" icon="alert">No record</Pill>;
    case 'absent': return <Pill>Didn’t work</Pill>;
    case 'cant': return <Pill look="next">Can’t come</Pill>;
    case 'left': return <Pill look="next">Left {slot.time}</Pill>;
    default: return <Pill>Starts {slot.start}</Pill>;
  }
}

export function useToast(): [ReactNode, (text: string) => void] {
  const [toast, setToast] = useState('');
  useEffect(() => {
    if (!toast) return;
    const id = setTimeout(() => setToast(''), 5000);
    return () => clearTimeout(id);
  }, [toast]);
  return [toast ? <div className="toast" role="status">{toast}</div> : null, setToast];
}

export const Problem = ({ text }: { text: string }) => (text ? <div className="line now" role="alert"><Icon name="alert" /><span>{text}</span></div> : null);
export const Offline = ({ error, retry }: { error: unknown; retry: () => void }) => (error
  ? <div className="line now" role="alert"><Icon name="alert" /><span style={{ flex: 1 }}>Not updated. Check the connection.</span><button type="button" className="lk" onClick={retry}>Try again</button></div> : null);

export function Seg<T extends string>({ label, options, value, onChange }: { label: string; options: Array<[T, string]>; value: T; onChange: (v: T) => void }) {
  return <div className="sw2" role="group" aria-label={label}>{options.map(([id, text]) => <button key={id} type="button" aria-pressed={id === value} onClick={() => onChange(id)}>{text}</button>)}</div>;
}
export const Chip = ({ on, onClick, children }: { on: boolean; onClick: () => void; children: ReactNode }) => <button type="button" aria-pressed={on} onClick={onClick}>{children}</button>;
export const Group = ({ title, children }: { title: string; children: ReactNode }) => <fieldset className="fld"><legend>{title}</legend>{children}</fieldset>;

/** 24-hour time typed on a number pad. */
export function TimeField({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <label className="tin"><span>{label}</span>
      <input type="text" inputMode="numeric" autoComplete="off" maxLength={5} placeholder="08:00" value={value} onChange={(e) => onChange(typeTime(e.target.value))} onFocus={(e) => e.target.select()} />
    </label>
  );
}
export function TextField({ label, value, onChange, type = 'text', placeholder, min, max, inputMode }: {
  label: string; value: string; onChange: (v: string) => void; type?: string; placeholder?: string; min?: string; max?: string; inputMode?: 'numeric' | 'tel' | 'decimal';
}) {
  return (
    <label className="tin plain"><span>{label}</span>
      <input type={type} dir={type === 'text' ? 'auto' : 'ltr'} autoComplete="off" value={value} placeholder={placeholder} min={min} max={max} inputMode={inputMode} onChange={(e) => onChange(e.target.value)} />
    </label>
  );
}
export function Search({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return <label className="srch"><Icon name="search" /><input type="search" autoComplete="off" aria-label={label} placeholder={label} value={value} onChange={(e) => onChange(e.target.value)} /></label>;
}
/** A field that opens a list to choose from. */
export const PickField = ({ label, value, onClick }: { label: string; value: string; onClick: () => void }) => (
  <button type="button" className="fbtn" onClick={onClick}><small>{label}</small><b>{value ? <bdi>{value}</bdi> : 'Choose'}</b><Icon name="chev" /></button>
);
export interface Option { id: string; name: string; note?: string }
/** One searchable list for every choice of a guard or a site. */
export function PickSheet({ title, options, onPick, onClose, empty = 'Nothing found.' }: { title: string; options: Option[] | null; onPick: (o: Option) => void; onClose: () => void; empty?: string }) {
  const [query, setQuery] = useState('');
  const shown = options?.filter((o) => matches(query, o.name));
  return (
    <Sheet title={title} onClose={onClose}>
      <Search label="Type a name" value={query} onChange={setQuery} />
      {!shown && <p role="status">Loading…</p>}
      {shown?.length === 0 && <p>{empty}</p>}
      {!!shown?.length && <div className="list tall">{shown.map((o) => <button key={o.id} type="button" className="row" onClick={() => onPick(o)}><span className="t"><b><bdi>{o.name}</bdi></b>{o.note && <small>{o.note}</small>}</span></button>)}</div>}
      <button type="button" className="btn out" onClick={onClose}>Back</button>
    </Sheet>
  );
}
/** Asks once more before something that is hard to undo. */
export function Confirm({ ask, yes, no = 'Keep', busy, onYes, onNo }: { ask: ReactNode; yes: string; no?: string; busy?: boolean; onYes: () => void; onNo: () => void }) {
  const id = useId();
  return (
    <div className="confirm" role="group" aria-labelledby={id}>
      <div className="line next"><Icon name="info" /><span id={id}>{ask}</span></div>
      <button type="button" className="btn del" disabled={busy} onClick={onYes}>{yes}</button>
      <button type="button" className="btn out" onClick={onNo}>{no}</button>
    </div>
  );
}
/** Remembers which sheet is open and closes it. */
export function useOpen<T>(): [T | null, (v: T | null) => void, () => void] {
  const [open, setOpen] = useState<T | null>(null);
  return [open, setOpen, useCallback(() => setOpen(null), [])];
}
