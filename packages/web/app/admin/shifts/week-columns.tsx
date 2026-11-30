import Link from 'next/link';
import type { ShiftInstance } from '@scourage/worklog-core';
import { shiftStatusColor, shiftColorChipClass } from '../../../lib/shift-colors';
import { LocationGroup } from './location-group';

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function fmtMonDay(iso: string) {
  const [, m, d] = iso.split('-').map(Number);
  return `${MONTHS[m - 1]} ${d}`;
}

interface WeekColumnsProps {
  weekStart: string; // YYYY-MM-DD (Sunday)
  days: { date: string; items: { instance: ShiftInstance; assigned: number; presentNow: number; end: string; graceMins: number }[] }[];
  prevHref: string;
  nextHref: string;
  nowISO: string;
  tz: string;
}

export function WeekColumns({ weekStart, days, prevHref, nextHref, nowISO, tz }: WeekColumnsProps) {
  return (
    <div>
      {/* Week nav */}
      <div className="mb-3 flex items-center justify-between">
        <Link href={prevHref} className="px-2 py-1 text-lg text-gray-500 hover:text-gray-900">‹</Link>
        <span className="text-base font-bold text-gray-900">Week of {fmtMonDay(weekStart)}</span>
        <Link href={nextHref} className="px-2 py-1 text-lg text-gray-500 hover:text-gray-900">›</Link>
      </div>

      {/* One row per place, one column per day, so the same place lines up across the week. */}
      <div className="overflow-x-auto pb-2">
        <div className="min-w-[64rem] md:min-w-0">
          <div className="mb-1 grid grid-cols-7 gap-2">
            {days.map(({ date }, idx) => {
              const [, m, d] = date.split('-').map(Number);
              return (
                <div key={date} className="text-center text-xs font-semibold text-gray-500">
                  {WEEKDAYS[idx]}<br />
                  <span className="text-gray-400">{MONTHS[m - 1]} {d}</span>
                </div>
              );
            })}
          </div>

          {(() => {
            const locs = [...new Set(days.flatMap((d) => d.items.map((i) => i.instance.location || '—')))]
              .sort((a, b) => a.localeCompare(b, 'he'));
            if (!locs.length) return <p className="text-center text-sm text-gray-300">—</p>;
            return locs.map((loc) => {
              const cells = days.map((d) => d.items.filter((i) => (i.instance.location || '—') === loc));
              const all = cells.flat();
              const sumAssigned = all.reduce((s, i) => s + i.assigned, 0);
              const sumHeadcount = all.reduce((s, i) => s + i.instance.headcount, 0);
              return (
                <LocationGroup key={loc} title={loc} summary={`${sumAssigned}/${sumHeadcount}`} defaultOpen>
                  <div className="grid grid-cols-7 gap-2">
                    {cells.map((groupItems, idx) => (
                      <div key={days[idx].date} className="space-y-1">
                        {groupItems.length === 0 && <p className="pt-1 text-center text-xs text-gray-300">—</p>}
                        {groupItems.map(({ instance, assigned, presentNow, end, graceMins }) => {
                          const understaffed = assigned < instance.headcount;
                          const color = shiftStatusColor({
                            status: instance.status,
                            assigned,
                            headcount: instance.headcount,
                            presentNow,
                            date: instance.date,
                            start: instance.start,
                            end,
                            nowISO,
                            tz,
                            graceMins,
                          });
                          const chipClass = shiftColorChipClass(color);
                          return (
                            <Link
                              key={instance.id}
                              href={`/admin/shifts/instances/${instance.id}`}
                              className={`block rounded p-1.5 text-xs leading-tight border-l-4 border-transparent ${chipClass}`}
                            >
                              <div className="font-medium truncate">{instance.location || '—'}</div>
                              <div className="text-[10px] opacity-80">{instance.start}–{instance.end}</div>
                              <div className="text-[10px]">{assigned}/{instance.headcount}{understaffed && ' ⚠'}</div>
                            </Link>
                          );
                        })}
                      </div>
                    ))}
                  </div>
                </LocationGroup>
              );
            });
          })()}
        </div>
      </div>
    </div>
  );
}
