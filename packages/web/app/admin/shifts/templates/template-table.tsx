import type { ReactNode } from 'react';
import Link from 'next/link';
import type { ShiftTemplate, TemplateSort, TemplateSortKey } from '@scourage/worklog-core';
import { dayRanges } from '../../../../lib/day-ranges';

type Row = Pick<ShiftTemplate, 'id' | 'location' | 'label' | 'days' | 'start' | 'end' | 'headcount'>;

/** `phone`: the column's width on a phone; the columns without one share the rest of the screen. */
type Column = { label: string; sortKey?: TemplateSortKey; phone?: string; cell: (t: Row) => ReactNode };

const COLUMNS: (Column & { siteOnly?: boolean })[] = [
  { label: 'Site', sortKey: 'site', siteOnly: true, cell: (t) => <span dir="auto" className="block font-medium">{t.location}</span> },
  { label: 'Shift', sortKey: 'shift', cell: (t) => <bdi className="text-gray-700">{t.label || '—'}</bdi> },
  { label: 'Days', phone: 'w-[4.5rem]', cell: (t) => <span className="text-gray-500">{dayRanges(t.days)}</span> },
  { label: 'Time', sortKey: 'time', phone: 'w-[3.75rem]', cell: (t) => <span className="text-gray-500">{t.start}–<wbr />{t.end}</span> },
  { label: 'Staff', sortKey: 'staff', phone: 'w-[3.5rem]', cell: (t) => <span className="text-gray-500">{t.headcount}</span> },
];

/**
 * Template list as a table whose headers sort it (?sort=&dir= in the URL). Each row is one template:
 * every cell links to it, and only the first cell's link is in the tab order.
 * On a phone the columns have fixed shares of the screen and long text wraps, so nothing scrolls sideways.
 */
export function TemplateTable({ templates, sort, showSite }: { templates: Row[]; sort: TemplateSort; showSite: boolean }) {
  const columns = COLUMNS.filter((c) => showSite || !c.siteOnly);
  return (
    <div className="overflow-x-auto rounded-lg border border-gray-200">
      <table className="w-full table-fixed text-sm sm:table-auto">
        <thead className="bg-gray-50 text-left text-xs text-gray-600 sm:text-sm">
          <tr>
            {columns.map((c) => {
              const active = c.sortKey !== undefined && c.sortKey === sort.key;
              const nextDir = active && sort.dir === 'asc' ? 'desc' : 'asc';
              return (
                <th
                  key={c.label}
                  scope="col"
                  aria-sort={active ? (sort.dir === 'asc' ? 'ascending' : 'descending') : undefined}
                  className={`whitespace-nowrap font-medium sm:w-auto ${c.phone ?? ''}`}
                >
                  {c.sortKey === undefined ? (
                    <span className="block px-1.5 py-2 sm:px-4">{c.label}</span>
                  ) : (
                    <Link
                      href={`?sort=${c.sortKey}&dir=${nextDir}`}
                      scroll={false}
                      title={`Sort by ${c.label.toLowerCase()}`}
                      className={`flex items-center gap-0.5 px-1.5 py-2 hover:text-gray-900 sm:gap-1 sm:px-4 ${active ? 'text-gray-900' : ''}`}
                    >
                      {c.label}
                      <span aria-hidden className={active ? '' : 'text-gray-300'}>
                        {active ? (sort.dir === 'asc' ? '▲' : '▼') : '⇅'}
                      </span>
                    </Link>
                  )}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody className="divide-y divide-gray-100">
          {templates.map((t) => (
            <tr key={t.id} className="hover:bg-gray-50">
              {columns.map((c, i) => (
                <td key={c.label} className="h-px p-0 align-top">
                  <Link
                    href={`/admin/shifts/templates/${t.id}`}
                    tabIndex={i === 0 ? undefined : -1}
                    aria-hidden={i === 0 ? undefined : true}
                    className="block h-full break-words px-1.5 py-3 sm:px-4"
                  >
                    {c.cell(t)}
                  </Link>
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
