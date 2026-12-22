'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import type { Attendance, ShiftRow } from '@scourage/worklog-core';
import { DateTime24 } from '../time24';
import { showDateTime } from '../../../lib/time24';
import { addDaysISO } from '../../../lib/date-range';
import { matchesSearch } from '../../../lib/search-select';

type Row = ShiftRow & { workerName: string };

/** What the admin is typing for one record while its row is open for editing. Times are Jerusalem 'YYYY-MM-DDTHH:MM'. */
type Draft = { checkIn: string; checkOut: string; hours: string };

const SOURCE: Record<ShiftRow['source'], { label: string; cls: string }> = {
  app: { label: '📱 App', cls: 'bg-green-50 text-green-800' },
  manager: { label: '🛠 Manager', cls: 'bg-blue-50 text-blue-800' },
  manual: { label: '✍️ Manual', cls: 'bg-amber-50 text-amber-800' },
  extra: { label: '✍️ Off-schedule', cls: 'bg-amber-50 text-amber-800' },
  missing: { label: '❌ No record', cls: 'bg-red-50 text-red-800' },
};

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
      [att.id]: { checkIn: toLocalInput(att.checkInAt), checkOut: toLocalInput(att.checkOutAt), hours: att.hours },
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
    if (draft.hours !== att.hours) {
      if (!draft.hours) {
        alert('Invalid hours');
        return;
      }
      payload.hours = draft.hours;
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
  const missing = shown.filter((r) => r.source === 'missing').length;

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
      <div className="overflow-x-auto">
        <p className="mb-2 text-xs text-gray-500">
          One row per assigned shift. {missing > 0 && <span className="font-medium text-red-700">❌ No record: {missing}. </span>}⚠ = outside allowed zone (in / out)
        </p>
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b text-left text-gray-500">
              <th className="py-2">Date</th>
              <th>Worker</th>
              <th>Location</th>
              <th>Shift</th>
              <th>Recorded</th>
              <th>Check-in Time</th>
              <th>Check-out Time</th>
              <th>Hours</th>
              <th>In-Geofence</th>
              <th>Photos</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((row) => {
              const src = SOURCE[row.source];
              const lead = (
                <>
                  <td className="py-2 pr-3">{row.date}</td>
                  <td className="pr-4" dir="auto">{row.workerName}</td>
                  <td className="pr-4" dir="auto">{row.location || '—'}</td>
                  <td className="whitespace-nowrap">{row.instanceId ? `${row.start}–${row.end}` : '—'}</td>
                  <td><span className={`whitespace-nowrap rounded px-1.5 py-0.5 text-xs ${src.cls}`}>{src.label}</span></td>
                </>
              );
              if (!row.attendance) {
                return (
                  <tr key={row.key} className={`border-b ${row.source === 'missing' ? 'bg-red-50/40' : ''}`}>
                    {lead}
                    {row.manual ? (
                      <>
                        <td>{row.manual.date} {row.manual.start || '—'}</td>
                        <td>{row.manual.end || '—'}</td>
                        <td>{row.manual.hours || '—'}</td>
                        <td>—</td>
                        <td>—</td>
                      </>
                    ) : (
                      <td colSpan={5}>
                        {row.ended ? (
                          <button
                            onClick={() => recordPerSchedule(row)}
                            disabled={saving === row.key}
                            className="rounded bg-gray-900 px-2 py-1 text-xs text-white disabled:opacity-50"
                          >
                            {saving === row.key ? 'Saving…' : `Record per schedule (${row.start}–${row.end})`}
                          </button>
                        ) : (
                          <span className="text-gray-500">⏳ In progress, not checked in</span>
                        )}
                      </td>
                    )}
                  </tr>
                );
              }
              const att = row.attendance;
              const id = att.id;
              const draft = drafts[id];
              const isLoading = saving === id;
              // An overnight shift (23:00–07:00) ends the next day: that is the date a typed check-out time gets.
              const endDay = row.start && row.end && row.end < row.start ? addDaysISO(row.date, 1) : row.date;

              return (
                <tr key={row.key} className={`border-b ${draft ? 'bg-blue-50/40' : ''}`}>
                  {lead}
                  {draft ? (
                    <>
                      <td className="py-1">
                        <DateTime24
                          value={draft.checkIn}
                          onChange={(v) => patchDraft(id, { checkIn: v })}
                          disabled={isLoading}
                          ariaLabel="Check-in"
                          defaultDate={row.date}
                        />
                      </td>
                      <td className="py-1">
                        <DateTime24
                          value={draft.checkOut}
                          onChange={(v) => patchDraft(id, { checkOut: v })}
                          disabled={isLoading}
                          ariaLabel="Check-out"
                          defaultDate={endDay}
                        />
                      </td>
                      <td>
                        <div className="flex items-center gap-2">
                          <input
                            type="number"
                            step="0.01"
                            value={draft.hours}
                            onChange={(e) => patchDraft(id, { hours: e.target.value })}
                            className="w-16 rounded border border-gray-300 px-2 py-1 text-sm"
                            aria-label="Hours"
                            title="Leave as is to recount the hours from the times"
                            disabled={isLoading}
                          />
                          <button
                            onClick={() => saveRow(att)}
                            disabled={isLoading}
                            className="rounded bg-blue-600 px-2 py-1 text-xs text-white disabled:opacity-50"
                          >
                            {isLoading ? 'Saving…' : 'Save'}
                          </button>
                          <button
                            onClick={() => closeEdit(id)}
                            disabled={isLoading}
                            className="rounded border border-gray-300 px-2 py-1 text-xs text-gray-700 disabled:opacity-50"
                          >
                            Cancel
                          </button>
                        </div>
                      </td>
                    </>
                  ) : (
                    <>
                      <td className="whitespace-nowrap tabular-nums">{showDateTime(toLocalInput(att.checkInAt), row.date) || '—'}</td>
                      <td className="whitespace-nowrap tabular-nums">{showDateTime(toLocalInput(att.checkOutAt), row.date) || '—'}</td>
                      <td>
                        <div className="flex items-center gap-2">
                          <span className="tabular-nums">{att.hours || '—'}</span>
                          <button
                            onClick={() => startEdit(att)}
                            className="rounded border border-gray-300 px-2 py-0.5 text-xs text-gray-700 hover:bg-gray-50"
                            aria-label={`Edit ${row.workerName}, ${row.date}`}
                          >
                            ✎ Edit
                          </button>
                        </div>
                      </td>
                    </>
                  )}
                  <td>
                    {row.source === 'app' ? (
                      <span className="flex gap-1">
                        <span title={att.checkInInGeofence ? 'Check-in inside the allowed zone' : 'Check-in outside the allowed zone'}>{att.checkInInGeofence ? '✓' : '⚠'}</span>
                        <span title={att.checkOutInGeofence ? 'Check-out inside the allowed zone' : 'Check-out outside the allowed zone'}>{att.checkOutInGeofence ? '✓' : '⚠'}</span>
                      </span>
                    ) : '—'}
                  </td>
                  <td className="flex gap-2 text-blue-600">
                    {att.checkInPhoto && (
                      <a href={`/api/admin/photo?name=${encodeURIComponent(att.checkInPhoto)}`} target="_blank" rel="noopener noreferrer" className="underline">
                        In
                      </a>
                    )}
                    {att.checkOutPhoto && (
                      <a href={`/api/admin/photo?name=${encodeURIComponent(att.checkOutPhoto)}`} target="_blank" rel="noopener noreferrer" className="underline">
                        Out
                      </a>
                    )}
                    {!att.checkInPhoto && !att.checkOutPhoto && '—'}
                  </td>
                </tr>
              );
            })}
            {shown.length === 0 && (
              <tr>
                <td colSpan={10} className="py-4 text-center text-gray-500">
                  {rows.length === 0 ? 'No shifts in this period.' : 'No rows match the search.'}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
