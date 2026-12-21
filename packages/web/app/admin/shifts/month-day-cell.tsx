'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';

export interface MonthShift {
  id: string;
  location: string;
  start: string;
  end: string;
  /** Tailwind classes of the status colour — computed on the server: the client bundle must not import worklog-core. */
  chipClass: string;
  assigned: number;
  headcount: number;
  workerNames: string[];
}

interface Props {
  date: string;
  dayNum: number;
  inMonth: boolean;
  isToday: boolean;
  /** 0–6 column of the day in the week, to open the popover towards the free side. */
  column: number;
  shifts: MonthShift[];
  dayHref: string;
}

const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function dayWord(date: string): string {
  const [, m, d] = date.split('-').map(Number);
  return `${MONTH_SHORT[m - 1]} ${d}`;
}

/**
 * One day of the month view. At rest it is compact: a small coloured square per shift (the legend colours) plus
 * the number of shifts and how many still need staff. Hover, focus or tap opens the full list of that day's shifts.
 */
export function MonthDayCell({ date, dayNum, inMonth, isToday, column, shifts, dayHref }: Props) {
  const [open, setOpen] = useState(false);
  const [pinned, setPinned] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  const needStaff = shifts.filter((s) => s.assigned < s.headcount).length;

  function close() {
    setOpen(false);
    setPinned(false);
  }

  // A tapped (pinned) popover closes on an outside tap or Escape.
  useEffect(() => {
    if (!open) return;
    function onDown(e: MouseEvent | TouchEvent) {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) close();
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') close();
    }
    document.addEventListener('mousedown', onDown);
    document.addEventListener('touchstart', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('touchstart', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const dayNumber = isToday ? (
    <span className="flex h-5 w-5 items-center justify-center rounded-full bg-blue-600 text-[11px] font-bold text-white">{dayNum}</span>
  ) : (
    <span className={`text-[11px] font-medium ${inMonth ? 'text-gray-700' : 'text-gray-300'}`}>{dayNum}</span>
  );

  if (shifts.length === 0) {
    return (
      <div className="min-h-[4.5rem] bg-white p-1">
        <div className="flex justify-end">{dayNumber}</div>
      </div>
    );
  }

  const label = `${dayWord(date)}: ${shifts.length} shift${shifts.length === 1 ? '' : 's'}${needStaff ? `, ${needStaff} need staff` : ''}`;
  // Cells in the right half open their popover towards the left so it stays on screen.
  const side = column >= 4 ? 'md:right-0' : 'md:left-0';

  return (
    <div
      ref={rootRef}
      className="relative min-h-[4.5rem] bg-white"
      onMouseEnter={() => { if (window.matchMedia('(hover: hover)').matches) setOpen(true); }}
      onMouseLeave={() => { if (!pinned) setOpen(false); }}
      onBlur={(e) => { if (!pinned && !e.currentTarget.contains(e.relatedTarget as Node | null)) setOpen(false); }}
    >
      <button
        type="button"
        aria-label={label}
        aria-expanded={open}
        aria-haspopup="dialog"
        onClick={() => { if (open && pinned) close(); else { setOpen(true); setPinned(true); } }}
        onFocus={() => setOpen(true)}
        className="block h-full min-h-[4.5rem] w-full p-1 text-left hover:bg-gray-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-500"
      >
        <span className="flex justify-end">{dayNumber}</span>
        <span className="mt-0.5 flex flex-wrap gap-0.5" aria-hidden="true">
          {shifts.map((s) => (
            <span key={s.id} className={`h-2 w-2 rounded-[2px] ${s.chipClass}`} />
          ))}
        </span>
        <span className="mt-1 flex items-center gap-1 text-[10px] leading-none text-gray-500" aria-hidden="true">
          <span>{shifts.length}</span>
          {needStaff > 0 && <span className="rounded bg-rose-100 px-1 py-0.5 font-semibold text-rose-700">⚠ {needStaff}</span>}
        </span>
      </button>

      {open && (
        <>
          <div className="fixed inset-0 z-20 bg-black/20 md:hidden" onClick={close} aria-hidden="true" />
          <div
            role="dialog"
            aria-label={label}
            className={`fixed inset-x-2 bottom-16 z-30 max-h-[60vh] overflow-y-auto rounded-xl border border-gray-200 bg-white p-3 shadow-xl md:absolute md:inset-x-auto md:bottom-auto md:top-full md:mt-1 md:w-80 md:max-w-[80vw] ${side}`}
          >
            <div className="mb-2 flex items-center justify-between gap-2">
              <span className="text-sm font-semibold text-gray-900">{label}</span>
              <button type="button" onClick={close} className="px-1 text-lg leading-none text-gray-400 md:hidden" aria-label="Close">×</button>
            </div>
            <ul className="space-y-1">
              {shifts.map((s) => (
                <li key={s.id}>
                  <Link
                    href={`/admin/shifts/instances/${s.id}`}
                    className="flex items-start gap-2 rounded-lg px-2 py-1.5 text-xs hover:bg-gray-50"
                  >
                    <span className={`mt-0.5 h-3 w-3 shrink-0 rounded-[3px] ${s.chipClass}`} />
                    <span className="min-w-0 flex-1">
                      <span className="block font-medium text-gray-900">
                        {s.start}–{s.end} · {s.location || 'No place'}
                      </span>
                      <span className="block truncate text-gray-500">
                        {s.assigned}/{s.headcount} assigned{s.workerNames.length ? ` · ${s.workerNames.join(', ')}` : ''}
                      </span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
            <Link href={dayHref} className="mt-2 block text-center text-xs font-medium text-blue-700 underline">Open day →</Link>
          </div>
        </>
      )}
    </div>
  );
}
