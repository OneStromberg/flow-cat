'use client';

import { Fragment, useState, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import type { Attendance, ShiftRow } from '@scourage/worklog-core';
import { formatHM, parseHM } from '@scourage/worklog-core/hours-text';
import { DateTime24 } from '../time24';
import { timeOnDay } from '../../../lib/time24';
import { addDaysISO } from '../../../lib/date-range';
import { fmtDay } from '../../../lib/format-time';
import { matchesSearch } from '../../../lib/search-select';

type Row = ShiftRow & { workerName: string };

/** What the admin is typing for one record while its row is open for editing. Times are Jerusalem 'YYYY-MM-DDTHH:MM', hours 'H:MM'. */
type Draft = { checkIn: string; checkOut: string; hours: string };

/** Where the shift stands, as words and a colour (also the strip at the row's edge). In the order the summary lists them. */
const STATUS: Record<ShiftRow['status'], { label: string; badge: string; edge: string }> = {
  in_progress: { label: 'In progress', badge: 'bg-blue-100 text-blue-800', edge: 'border-s-blue-500' },
  not_checked_in: { label: 'Not checked in', badge: 'bg-white text-red-700 ring-1 ring-inset ring-red-300', edge: 'border-s-red-300' },
  no_checkout: { label: 'No check-out', badge: 'bg-amber-100 text-amber-900', edge: 'border-s-amber-500' },
  missing: { label: 'No record', badge: 'bg-red-100 text-red-800', edge: 'border-s-red-500' },
  finished: { label: 'Finished', badge: 'bg-green-100 text-green-800', edge: 'border-s-green-500' },
};

/** Who recorded it. */
const SOURCE: Record<ShiftRow['source'], string> = { app: '📱 App', manager: '🛠 Manager', manual: '✍️ Manual', extra: '✍️ Off-schedule', missing: '' };

// mirror the TZ hardcoded for display formatting — admin always types Jerusalem wall-clock
const COMPANY_TZ = 'Asia/Jerusalem';

// Duplicated (not imported) from @scourage/worklog-core's time/dates.ts:
// value-importing ANY runtime export from the package barrel (index.ts) transitively pulls in
// @google-cloud/firestore -> grpc-js, which needs Node's `tls`/`net` and breaks this 'use client'
// component's browser bundle (`next build` fails: "Module not found: Can't resolve 'tls'/'net'").
// Every other 'use client' component in this app only ever `import type` from this package for
// the same reason — keep this copy byte-identical to the source of truth in worklog-core.
function wallClockISO(d: Date, tz: string): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).formatToParts(d);
  const g = (k: string) => parts.find((p) => p.type === k)?.value ?? '';
  const hour = g('hour') === '24' ? '00' : g('hour');
  return `${g('year')}-${g('month')}-${g('day')}T${hour}:${g('minute')}:${g('second')}`;
}

// ponytail: ignores the once-a-year DST transition hour; not worth a tz lib for shift logic.
function localWallClockToUTC(date: string, hhmm: string, tz: string): string {
  const asUTC = Date.parse(`${date}T${hhmm}:00Z`);
  if (Number.isNaN(asUTC)) return '';
  const probe = new Date(asUTC);
  const offset = Date.parse(wallClockISO(probe, tz) + 'Z') - Date.parse(wallClockISO(probe, 'UTC') + 'Z');
  return new Date(asUTC - offset).toISOString();
}

function toLocalInput(iso: string): string {
  if (!iso) return '';
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return '';
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: COMPANY_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(new Date(t));
  const g = (k: string) => parts.find((p) => p.type === k)?.value ?? '';
  return `${g('year')}-${g('month')}-${g('day')}T${g('hour')}:${g('minute')}`;
}

function localToUtcIso(local: string): string {
  const [date, hm] = local.split('T');
  if (!date || !hm) return '';
  return localWallClockToUTC(date, hm, COMPANY_TZ);
}

export function AttendanceClient({ rows }: { rows: Row[] }) {
  const router = useRouter();
  const [saving, setSaving] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [query, setQuery] = useState('');

  async function recordPerSchedule(row: Row) {
    setSaving(row.key);
    try {
      const res = await fetch('/api/admin/attendance', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'record', instanceId: row.instanceId, phone: row.phone }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        alert('Error: ' + (data.error || 'Failed to save'));
        return;
      }
      router.refresh();
    } catch (err) {
      console.error('record failed:', err);
      alert('Network error');
    } finally {
      setSaving(null);
    }
  }

  function startEdit(att: Attendance) {
    setDrafts((prev) => ({
      ...prev,
      [att.id]: { checkIn: toLocalInput(att.checkInAt), checkOut: toLocalInput(att.checkOutAt), hours: formatHM(att.hours) },
    }));
  }

  function closeEdit(id: string) {
    setDrafts((prev) => {
      const next = { ...prev };
      delete next[id];
      return next;
    });
  }

  function patchDraft(id: string, part: Partial<Draft>) {
    setDrafts((prev) => ({ ...prev, [id]: { ...prev[id], ...part } }));
  }

  // Sends only what changed. Without a new hours value the server recounts hours from the two times.
  async function saveRow(att: Attendance) {
    const draft = drafts[att.id];
    if (!draft) return;
    const payload: Record<string, string> = { attendanceId: att.id };

    if (draft.checkIn !== toLocalInput(att.checkInAt)) {
      const checkInAt = localToUtcIso(draft.checkIn);
      if (!checkInAt) {
        alert('Invalid check-in time');
        return;
      }
      payload.checkInAt = checkInAt;
    }
    if (draft.checkOut !== toLocalInput(att.checkOutAt)) {
      const checkOutAt = localToUtcIso(draft.checkOut);
      if (!checkOutAt) {
        alert('Invalid check-out time');
        return;
      }
      payload.checkOutAt = checkOutAt;
    }
    if (draft.hours !== formatHM(att.hours)) {
      const hours = parseHM(draft.hours);
      if (hours === null) {
        alert('Enter the hours as hours and minutes, for example 8:30');
        return;
      }
      payload.hours = String(Math.round(hours * 10000) / 10000);
    }
    if (Object.keys(payload).length === 1) {
      closeEdit(att.id);
      return;
    }

    setSaving(att.id);
    try {
      const res = await fetch('/api/admin/attendance', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        alert('Error: ' + (data.error || 'Failed to save'));
        return;
      }

      closeEdit(att.id);
      router.refresh();
    } catch (err) {
      console.error('save failed:', err);
      alert('Network error');
    } finally {
      setSaving(null);
    }
  }

  const shown = rows.filter((r) => matchesSearch([r.workerName, r.location, r.phone], query));
  const counts = (Object.keys(STATUS) as ShiftRow['status'][])
    .map((status) => ({ status, n: shown.filter((r) => r.status === status).length }))
    .filter((c) => c.n > 0);
  // The rows come sorted by date, so each day is one run of rows.
  const days = [...new Set(shown.map((r) => r.date))].map((date) => ({ date, rows: shown.filter((r) => r.date === date) }));

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <input
          type="search"
          dir="auto"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search worker or place"
          aria-label="Search worker or place"
          className="w-full max-w-xs rounded border border-gray-300 px-3 py-1.5 text-sm"
        />
        {query.trim() && (
          <span className="text-xs text-gray-500">
            {shown.length} of {rows.length} rows
          </span>
        )}
      </div>
      <p className="mb-3 flex flex-wrap items-center gap-2 text-xs text-gray-500">
        One row per assigned shift.
        {counts.map((c) => <StatusBadge key={c.status} status={c.status} count={c.n} />)}
      </p>
      {/* One markup for both layouts: a table from 840px up (a phone in landscape); below it every row is a small card (a 3-column grid), so nothing scrolls sideways. */}
      <table className="block w-full text-sm min-[840px]:table">
        <thead className="hidden min-[840px]:table-header-group">
          <tr className="border-b text-left text-gray-500">
            <th className="py-2 pl-3 pr-3">Status</th>
            <th className="pr-3">Worker</th>
            <th className="pr-3">Location</th>
            <th className="whitespace-nowrap pr-3">Check-in</th>
            <th className="whitespace-nowrap pr-3">Check-out</th>
            <th className="pr-3">Hours</th>
            <th className="pr-3">Shift</th>
            <th className="pr-3">Recorded</th>
            <th className="pr-3">Photos</th>
            <th><span className="sr-only">Edit</span></th>
          </tr>
        </thead>
        {days.map((day) => (
        <tbody key={day.date} className="block min-[840px]:table-row-group">
          <tr className="block min-[840px]:table-row">
            <th colSpan={10} scope="rowgroup" className="block bg-gray-200/70 px-3 py-1.5 text-left font-semibold min-[840px]:table-cell">
              {`${fmtDay(day.date, 'en')}.${day.date.slice(0, 4)}`}
            </th>
          </tr>
          {day.rows.map((row) => {
            const att = row.attendance;
            const draft = att ? drafts[att.id] : undefined;
            const rowCls = `${ROW} border-s-4 ${STATUS[row.status].edge} ${draft ? 'bg-blue-50/40' : 'border-b bg-white'}`;
            const lead = (
              <>
                <td className="order-2 text-right min-[840px]:py-2 min-[840px]:pl-3 min-[840px]:pr-3 min-[840px]:text-left"><StatusBadge status={row.status} /></td>
                <td className="order-1 col-span-2 font-medium max-[839px]:text-left min-[840px]:pr-3" dir="auto">{row.workerName}</td>
                <td className="order-3 col-span-3 text-gray-600 max-[839px]:text-left min-[840px]:pr-3" dir="auto">{row.location || '—'}</td>
              </>
            );
            // The plan and who recorded it are for reference, so they stay small.
            const plan = (
              <>
                <td className="order-7 whitespace-nowrap text-xs tabular-nums text-gray-500 min-[840px]:pr-3">
                  {row.instanceId ? <><span className="min-[840px]:hidden">Shift </span>{row.start}–{row.end}</> : <span className="max-[839px]:hidden">—</span>}
                </td>
                <td className="order-8 whitespace-nowrap text-xs text-gray-500 min-[840px]:pr-3">{SOURCE[row.source] || <span className="max-[839px]:hidden">—</span>}</td>
              </>
            );
            if (!att) {
              return (
                <tr key={row.key} className={rowCls}>
                  {lead}
                  {row.manual ? (
                    <>
                      <TimeCell label="In" value={`${row.manual.date}T${row.manual.start}`} day={row.date} />
                      <TimeCell label="Out" value={`${row.manual.date}T${row.manual.end}`} day={row.date} />
                      <HoursCell hours={row.manual.hours} />
                    </>
                  ) : (
                    <td colSpan={3} className={`order-4 col-span-3 py-1 ${row.ended ? '' : 'hidden min-[840px]:table-cell'}`}>
                      {row.ended ? (
                        <button
                          onClick={() => recordPerSchedule(row)}
                          disabled={saving === row.key}
                          aria-label={`Record ${row.workerName} per schedule, ${row.start}–${row.end}`}
                          className="rounded bg-gray-900 px-3 py-1.5 text-xs text-white disabled:opacity-50"
                        >
                          {saving === row.key ? 'Saving…' : 'Record per schedule'}
                        </button>
                      ) : <span className="text-gray-500">—</span>}
                    </td>
                  )}
                  {plan}
                  <td className="hidden text-gray-500 min-[840px]:table-cell">—</td>
                  <td className="hidden min-[840px]:table-cell" />
                </tr>
              );
            }
            const id = att.id;
            const isLoading = saving === id;
            // An overnight shift (23:00–07:00) ends the next day: that is the date a typed check-out time gets.
            const endDay = row.start && row.end && row.end < row.start ? addDaysISO(row.date, 1) : row.date;

            return (
              <Fragment key={row.key}>
                <tr className={rowCls}>
                  {lead}
                  <TimeCell label="In" value={toLocalInput(att.checkInAt)} day={row.date} />
                  <TimeCell label="Out" value={toLocalInput(att.checkOutAt)} day={row.date} />
                  <HoursCell hours={att.hours} />
                  {plan}
                  <td className={`order-10 col-span-3 min-[840px]:pr-3 ${att.checkInPhoto || att.checkOutPhoto ? '' : 'hidden min-[840px]:table-cell'}`}>
                    <span className="flex gap-2 text-xs">
                      <span className="text-gray-500 min-[840px]:hidden">Photos</span>
                      {att.checkInPhoto && <PhotoLink name={att.checkInPhoto} label="In" />}
                      {att.checkOutPhoto && <PhotoLink name={att.checkOutPhoto} label="Out" />}
                      {!att.checkInPhoto && !att.checkOutPhoto && <span className="text-gray-500">—</span>}
                    </span>
                  </td>
                  <td className="order-9 text-right">
                    {!draft && (
                      <button
                        onClick={() => startEdit(att)}
                        className="whitespace-nowrap rounded border border-gray-300 bg-white px-2 py-1 text-xs text-gray-700 hover:bg-gray-50"
                        aria-label={`Edit ${row.workerName}, ${row.date}`}
                      >
                        ✎ Edit
                      </button>
                    )}
                  </td>
                </tr>
                {draft && (
                  <tr className={`block border-b border-s-4 bg-blue-50/40 min-[840px]:table-row ${STATUS[row.status].edge}`}>
                    <td colSpan={10} className="block px-3 pb-3 min-[840px]:table-cell">
                      <div className="flex flex-wrap items-end gap-x-5 gap-y-3">
                        <EditField label="Check-in">
                          <DateTime24
                            value={draft.checkIn}
                            onChange={(v) => patchDraft(id, { checkIn: v })}
                            disabled={isLoading}
                            ariaLabel="Check-in"
                            defaultDate={row.date}
                          />
                        </EditField>
                        <EditField label="Check-out">
                          <DateTime24
                            value={draft.checkOut}
                            onChange={(v) => patchDraft(id, { checkOut: v })}
                            disabled={isLoading}
                            ariaLabel="Check-out"
                            defaultDate={endDay}
                          />
                        </EditField>
                        <EditField label="Hours">
                          <input
                            type="text"
                            placeholder="8:30"
                            value={draft.hours}
                            onChange={(e) => patchDraft(id, { hours: e.target.value })}
                            className="w-20 rounded border border-gray-300 px-2 py-1 text-sm"
                            aria-label="Hours and minutes"
                            title="Leave as is to recount the hours from the times"
                            disabled={isLoading}
                          />
                        </EditField>
                        <div className="flex gap-2">
                          <button
                            onClick={() => saveRow(att)}
                            disabled={isLoading}
                            className="rounded bg-blue-600 px-3 py-1.5 text-sm text-white disabled:opacity-50"
                          >
                            {isLoading ? 'Saving…' : 'Save'}
                          </button>
                          <button
                            onClick={() => closeEdit(id)}
                            disabled={isLoading}
                            className="rounded border border-gray-300 bg-white px-3 py-1.5 text-sm text-gray-700 disabled:opacity-50"
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    </td>
                  </tr>
                )}
              </Fragment>
            );
          })}
        </tbody>
        ))}
      </table>
      {shown.length === 0 && (
        <p className="py-4 text-center text-sm text-gray-500">
          {rows.length === 0 ? 'No shifts in this period.' : 'No rows match the search.'}
        </p>
      )}
    </div>
  );
}

const ROW = 'grid grid-cols-[1fr_1fr_auto] items-center gap-x-3 gap-y-1 px-3 py-3 min-[840px]:table-row';

function StatusBadge({ status, count }: { status: ShiftRow['status']; count?: number }) {
  const { label, badge } = STATUS[status];
  return <span className={`inline-block whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ${badge}`}>{label}{count !== undefined && `: ${count}`}</span>;
}

/** Check-in or check-out, the largest figures of a row. `value` is 'YYYY-MM-DDTHH:MM'; a date other than the row's day is named next to it. */
function TimeCell({ label, value, day }: { label: 'In' | 'Out'; value: string; day: string }) {
  const { time, note } = timeOnDay(value, day);
  return (
    <td className={`${label === 'In' ? 'order-4' : 'order-5'} tabular-nums min-[840px]:pr-3`}>
      <span className="block text-xs text-gray-500 min-[840px]:hidden">{label}{note && ` · ${note}`}</span>
      <span className="whitespace-nowrap text-xl font-semibold min-[840px]:text-lg">{time || '—'}</span>
      {note && <>{' '}<span className="hidden whitespace-nowrap text-xs text-gray-500 min-[840px]:inline">{note}</span></>}
    </td>
  );
}

/** Hours as H:MM; text typed in the sheet that is not a number is shown as it is, never hidden. */
function HoursCell({ hours }: { hours: string }) {
  return (
    <td className="order-6 text-right tabular-nums min-[840px]:pr-3 min-[840px]:text-left">
      <span className="block text-xs text-gray-500 min-[840px]:hidden">Hours</span>
      <span className="whitespace-nowrap text-base font-medium min-[840px]:text-sm">{formatHM(hours) || hours || '—'}</span>
    </td>
  );
}

function PhotoLink({ name, label }: { name: string; label: string }) {
  return (
    <a href={`/api/admin/photo?name=${encodeURIComponent(name)}`} target="_blank" rel="noopener noreferrer" className="text-blue-600 underline">
      {label}
    </a>
  );
}

function EditField({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <div className="mb-1 text-xs text-gray-500">{label}</div>
      {children}
    </div>
  );
}
