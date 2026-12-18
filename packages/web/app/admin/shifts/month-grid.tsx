import Link from 'next/link';
import type { Day } from './page';
import { shiftStatusColor, shiftColorChipClass } from '../../../lib/shift-colors';
import { MonthDayCell } from './month-day-cell';

interface MonthGridProps {
  monthLabel: string;
  weeks: Day[][];
  prevHref: string;
  nextHref: string;
  nowISO: string;
  tz: string;
}

export function MonthGrid({ monthLabel, weeks, prevHref, nextHref, nowISO, tz }: MonthGridProps) {
  return (
    <div>
      {/* Month nav */}
      <div className="mb-2 flex items-center justify-between">
        <Link href={prevHref} className="px-2 py-1 text-lg text-gray-500 hover:text-gray-900">
          ‹
        </Link>
        <span className="text-base font-bold text-gray-900">{monthLabel}</span>
        <Link href={nextHref} className="px-2 py-1 text-lg text-gray-500 hover:text-gray-900">
          ›
        </Link>
      </div>

      {/* Weekday header */}
      <div className="grid grid-cols-7 mb-px">
        {['S','M','T','W','T','F','S'].map((d, i) => (
          <div key={i} className="py-1 text-center text-[11px] font-medium text-gray-400">
            {d}
          </div>
        ))}
      </div>

      {/* Calendar grid: compact at rest, the full list of a day opens on hover / tap */}
      <div className="grid grid-cols-7 gap-px bg-gray-200">
        {weeks.flatMap((week) => week.map((day, column) => (
          <MonthDayCell
            key={day.date}
            date={day.date}
            dayNum={day.dayNum}
            inMonth={day.inMonth}
            isToday={day.isToday}
            column={column}
            dayHref={`?view=day&date=${day.date}`}
            shifts={day.items.map(({ instance, assigned, presentNow, graceMins, workerNames }) => ({
              id: instance.id,
              location: instance.location,
              start: instance.start,
              end: instance.end,
              assigned,
              headcount: instance.headcount,
              workerNames,
              chipClass: shiftColorChipClass(shiftStatusColor({
                status: instance.status,
                assigned,
                headcount: instance.headcount,
                presentNow,
                date: instance.date,
                start: instance.start,
                end: instance.end,
                nowISO,
                tz,
                graceMins,
              })),
            }))}
          />
        )))}
      </div>
    </div>
  );
}
