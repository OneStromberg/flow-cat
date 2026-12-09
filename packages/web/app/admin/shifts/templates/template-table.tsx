import type { ReactNode } from 'react';
import Link from 'next/link';
import type { ShiftTemplate, TemplateSort, TemplateSortKey } from '@scourage/worklog-core';

type Row = Pick<ShiftTemplate, 'id' | 'location' | 'label' | 'days' | 'start' | 'end' | 'headcount'>;

type Column = { label: string; sortKey?: TemplateSortKey; wrap?: boolean; cell: (t: Row) => ReactNode };

const COLUMNS: (Column & { siteOnly?: boolean })[] = [
  { label: 'Site', sortKey: 'site', siteOnly: true, cell: (t) => <bdi className="font-medium">{t.location}</bdi> },
  { label: 'Shift', sortKey: 'shift', cell: (t) => <bdi className="text-gray-700">{t.label || '—'}</bdi> },
  { label: 'Days', wrap: true, cell: (t) => <span className="text-gray-500">{t.days.join(', ')}</span> },
  { label: 'Time', sortKey: 'time', cell: (t) => <span className="text-gray-500">{t.start}–{t.end}</span> },
  { label: 'Staff', sortKey: 'staff', cell: (t) => <span className="text-gray-500">{t.headcount}</span> },
];

/**
 * Template list as a table whose headers sort it (?sort=&dir= in the URL). Each row is one template:
 * every cell links to it, and only the first cell's link is in the tab order.
 */
export function TemplateTable({ templates, sort, showSite }: { templates: Row[]; sort: TemplateSort; showSite: boolean }) {
  const columns = COLUMNS.filter((c) => showSite || !c.siteOnly);
  return (
    <div className="overflow-x-auto rounded-lg border border-gray-200">
      <table className="min-w-full text-sm">
        <thead className="bg-gray-50 text-left text-gray-600">
          <tr>
            {columns.map((c) => {
              const active = c.sortKey !== undefined && c.sortKey === sort.key;
              const nextDir = active && sort.dir === 'asc' ? 'desc' : 'asc';
              return (
                <th
                  key={c.label}
                  scope="col"
                  aria-sort={c.sortKey === undefined ? undefined : active ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'}
                  className="whitespace-nowrap font-medium"
                >
                  {c.sortKey === undefined ? (
                    <span className="block px-4 py-2">{c.label}</span>
                  ) : (
                    <Link
                      href={`?sort=${c.sortKey}&dir=${nextDir}`}
                      scroll={false}
                      title={`Sort by ${c.label.toLowerCase()}`}
                      className={`flex items-center gap-1 px-4 py-2 hover:text-gray-900 ${active ? 'text-gray-900' : ''}`}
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
                <td key={c.label} className={`h-px p-0 ${c.wrap ? 'min-w-36' : 'whitespace-nowrap'}`}>
                  <Link
                    href={`/admin/shifts/templates/${t.id}`}
                    tabIndex={i === 0 ? undefined : -1}
                    aria-hidden={i === 0 ? undefined : true}
                    className="block h-full px-4 py-3"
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
