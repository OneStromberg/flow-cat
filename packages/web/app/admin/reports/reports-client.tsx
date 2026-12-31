'use client';
import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { formatHM } from '@scourage/worklog-core/hours-text';
import { csvFileText } from '../../../lib/csv';
import { narrowFilters, type SiteWorkerPair } from '../../../lib/report-filters';

type ReportType =
  | 'hours_shift'
  | 'hours_employee'
  | 'hours_location'
  | 'payroll'
  | 'exceptions'
  | 'report_by_object'
  | 'report_by_person'
  | 'report_pivot'
  | 'report_summary';

const REPORT_LABELS: Record<ReportType, string> = {
  hours_shift: 'Hours by Shift',
  hours_employee: 'Hours by Employee',
  hours_location: 'Hours by Location',
  payroll: 'Payroll Summary',
  exceptions: 'Attendance Exceptions',
  report_by_object: 'By site (spreadsheet, Hebrew)',
  report_by_person: 'By worker (spreadsheet, Hebrew)',
  report_pivot: 'Worker × Site pivot (spreadsheet, Hebrew)',
  report_summary: 'Summary table',
};

// Reports that can be based on check-ins, on planned shifts or on both, with or without rounding.
const HOURS_REPORTS: ReportType[] = ['hours_shift', 'hours_employee', 'hours_location'];

type Basis = 'actual' | 'planned' | 'both';
const BASIS_LABELS: Record<Basis, string> = { actual: 'Actual check-ins', planned: 'Planned shifts', both: 'Both, with the difference' };

const XLSX_CONTENT_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

function currentMonthRange(): { from: string; to: string } {
  const now = new Date();
  const y = now.getFullYear();
  const m = now.getMonth();
  const pad = (n: number) => String(n).padStart(2, '0');
  const fmt = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  return { from: fmt(new Date(y, m, 1)), to: fmt(new Date(y, m + 1, 0)) };
}

function downloadCsv(filename: string, header: string[], rows: string[][]) {
  // The BOM makes Excel read the file as UTF-8, so Hebrew and Russian names are not garbled.
  const blob = new Blob([csvFileText(header, rows)], { type: 'text/csv;charset=utf-8;' });
  downloadBlob(filename, blob);
}

function downloadBlob(filename: string, blob: Blob) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

function filenameFromContentDisposition(cd: string | null): string | null {
  if (!cd) return null;
  const match = /filename="?([^"]+)"?/.exec(cd);
  return match ? match[1] : null;
}

interface ReportResult {
  /** File name of the CSV. */
  name: string;
  /** The tab the table was also written to, if it was. */
  tab?: string;
  header: string[];
  rows: string[][];
  marks?: { rounded: Array<[number, number]>; noRecord: number[]; total: boolean };
  /** What was asked for: the spreadsheet is made from the same choices as the table on screen, even if they were changed since. */
  request: Record<string, unknown>;
}

interface ReportsClientProps {
  locationNames: string[];
  workerOptions: { phone: string; name: string }[];
  placesByClient: Record<string, string[]>;
}

export function ReportsClient({ locationNames, workerOptions, placesByClient }: ReportsClientProps) {
  const defaults = currentMonthRange();
  const [type, setType] = useState<ReportType>('hours_shift');
  const [basis, setBasis] = useState<Basis>('actual');
  const [round, setRound] = useState(false);
  const [from, setFrom] = useState(defaults.from);
  const [to, setTo] = useState(defaults.to);
  const [locations, setLocations] = useState<string[]>([]);
  const [employeePhones, setEmployeePhones] = useState<string[]>([]);
  const [client, setClient] = useState('');
  const [compare, setCompare] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ReportResult | null>(null);
  const [downloadedFile, setDownloadedFile] = useState<string | null>(null);

  const clientNames = Object.keys(placesByClient).sort((a, b) => a.localeCompare(b));
  /** The hours tables and the payroll can show what changed against the hours saved at check-out. */
  const isHours = HOURS_REPORTS.includes(type);
  const comparable = type === 'payroll' || ((type === 'hours_employee' || type === 'hours_location') && basis === 'actual');

  // Who worked where in the chosen period: the site and worker lists narrow each other.
  const [pairs, setPairs] = useState<SiteWorkerPair[] | null>(null);
  useEffect(() => {
    setPairs(null);
    if (!from || !to || from > to) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      fetch(`/api/admin/reports/relations?from=${from}&to=${to}`)
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => { if (!cancelled && d?.ok) setPairs(d.pairs as SiteWorkerPair[]); })
        .catch(() => { /* without the relation the lists simply stay complete */ });
    }, 250);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [from, to]);

  const narrowed = useMemo(
    () => narrowFilters({ pairs, sites: locationNames, workers: workerOptions, selectedSites: locations, selectedPhones: employeePhones }),
    [pairs, locationNames, workerOptions, locations, employeePhones],
  );
  // Picks that no longer fit the other list are dropped (they could not match anything), and the admin is told which.
  const [droppedNote, setDroppedNote] = useState<string | null>(null);

  // Places that count no Shabbat hours although people worked in the usual window in this period (a warning only).
  const [premiumCheck, setPremiumCheck] = useState<Array<{ site: string; hours: number; visits: number }>>([]);
  useEffect(() => {
    setPremiumCheck([]);
    if (!from || !to || from > to) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      fetch(`/api/admin/reports/premium-check?from=${from}&to=${to}`)
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => { if (!cancelled && d?.ok) setPremiumCheck(d.places as Array<{ site: string; hours: number; visits: number }>); })
        .catch(() => { /* without the check there is simply no warning */ });
    }, 400);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [from, to]);
  useEffect(() => {
    const droppedSites = locations.filter((l) => !narrowed.selectedSites.includes(l));
    const droppedPhones = employeePhones.filter((p) => !narrowed.selectedPhones.includes(p));
    if (droppedSites.length === 0 && droppedPhones.length === 0) return;
    const nameOf = (phone: string) => workerOptions.find((w) => w.phone === phone)?.name ?? phone;
    setLocations(narrowed.selectedSites);
    setEmployeePhones(narrowed.selectedPhones);
    setDroppedNote(`Removed from your selection, no shifts together in this period: ${[...droppedSites, ...droppedPhones.map(nameOf)].join(', ')}.`);
  }, [narrowed, locations, employeePhones, workerOptions]);
  const narrowing = pairs !== null && (locations.length > 0 || employeePhones.length > 0);

  function toggleLocation(name: string) {
    setDroppedNote(null);
    setLocations((prev) => (prev.includes(name) ? prev.filter((l) => l !== name) : [...prev, name]));
  }

  function toggleEmployee(phone: string) {
    setDroppedNote(null);
    setEmployeePhones((prev) => (prev.includes(phone) ? prev.filter((p) => p !== phone) : [...prev, phone]));
  }

  function onClientChange(name: string) {
    setClient(name);
    setDroppedNote(null);
    if (name && placesByClient[name]) {
      setLocations(placesByClient[name]);
    }
  }

  async function generate() {
    setBusy(true);
    setError(null);
    setDroppedNote(null);
    setResult(null);
    setDownloadedFile(null);
    const request = {
      type, from, to, locations, employeePhones, compare: comparable && compare,
      ...(isHours ? { basis, round: basis !== 'planned' && round } : {}),
    };
    try {
      const res = await fetch('/api/admin/reports', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(request),
      });

      const contentType = res.headers.get('Content-Type') ?? '';
      if (contentType.includes(XLSX_CONTENT_TYPE)) {
        if (!res.ok) {
          setError('Failed to generate report');
          return;
        }
        const blob = await res.blob();
        const filename = filenameFromContentDisposition(res.headers.get('Content-Disposition')) ?? `report ${from}..${to}.xlsx`;
        downloadBlob(filename, blob);
        setDownloadedFile(filename);
      } else {
        const data = await res.json();
        if (!res.ok || !data.ok) {
          setError(data.error ?? 'Failed to generate report');
        } else {
          setResult({ name: data.name, tab: data.tab, header: data.header, rows: data.rows, marks: data.marks, request });
        }
      }
    } catch {
      setError('Network error');
    } finally {
      setBusy(false);
    }
  }

  async function downloadTableXlsx(request: Record<string, unknown>) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/admin/reports', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...request, format: 'xlsx' }),
      });
      if (!res.ok || !(res.headers.get('Content-Type') ?? '').includes(XLSX_CONTENT_TYPE)) {
        setError('Failed to generate the spreadsheet');
        return;
      }
      const blob = await res.blob();
      const filename = filenameFromContentDisposition(res.headers.get('Content-Disposition')) ?? `report ${from}..${to}.xlsx`;
      downloadBlob(filename, blob);
      setDownloadedFile(filename);
    } catch {
      setError('Network error');
    } finally {
      setBusy(false);
    }
  }

  const rounded = new Set(result?.marks?.rounded.map(([r, c]) => `${r}:${c}`));
  const noRecord = new Set(result?.marks?.noRecord);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap gap-4 items-end">
        <div className="flex flex-col gap-1">
          <label className="text-sm font-medium text-gray-700">Report type</label>
          <select
            value={type}
            onChange={(e) => setType(e.target.value as ReportType)}
            className="rounded border border-gray-300 px-3 py-2 text-sm"
          >
            {(Object.entries(REPORT_LABELS) as [ReportType, string][]).map(([v, l]) => (
              <option key={v} value={v}>{l}</option>
            ))}
          </select>
        </div>
        <div className="flex flex-col gap-1">
          <label className="text-sm font-medium text-gray-700">From</label>
          <input
            type="date"
            value={from}
            onChange={(e) => setFrom(e.target.value)}
            className="rounded border border-gray-300 px-3 py-2 text-sm"
          />
        </div>
        <div className="flex flex-col gap-1">
          <label className="text-sm font-medium text-gray-700">To</label>
          <input
            type="date"
            value={to}
            onChange={(e) => setTo(e.target.value)}
            className="rounded border border-gray-300 px-3 py-2 text-sm"
          />
        </div>
      </div>

      {isHours && (
        <div className="space-y-2">
          <div className="flex flex-wrap items-end gap-4">
            <div className="flex flex-col gap-1">
              <label htmlFor="report-basis" className="text-sm font-medium text-gray-700">Based on</label>
              <select
                id="report-basis"
                value={basis}
                onChange={(e) => setBasis(e.target.value as Basis)}
                className="rounded border border-gray-300 px-3 py-2 text-sm"
              >
                {(Object.entries(BASIS_LABELS) as [Basis, string][]).map(([v, l]) => (
                  <option key={v} value={v}>{l}</option>
                ))}
              </select>
            </div>
            <label className={`flex items-center gap-2 py-2 text-sm ${basis === 'planned' ? 'text-gray-400' : 'text-gray-700'}`}>
              <input type="checkbox" checked={basis !== 'planned' && round} disabled={basis === 'planned'} onChange={(e) => setRound(e.target.checked)} />
              Round times
            </label>
          </div>
          <p className="max-w-2xl text-xs text-gray-500">
            {basis === 'planned'
              ? 'Planned times of the shifts guards came to; there is nothing to round. '
              : round
                ? 'Check-in and check-out go to the nearest half hour, counted from the planned start and end. Up to 15 minutes is ignored; leaving up to 20 minutes late counts as the planned end. '
                : 'Times as recorded. Hours start at the planned start: arriving early is not counted. '}
            {basis !== 'actual' && type === 'hours_shift' && 'A shift nobody checked in to is listed as “No record” and not counted. '}
            Check-in records do not change.
          </p>
        </div>
      )}

      <div className="flex flex-wrap gap-6 items-start">
        {clientNames.length > 0 && (
          <div className="flex flex-col gap-1">
            <label className="text-sm font-medium text-gray-700">Client</label>
            <select
              value={client}
              onChange={(e) => onClientChange(e.target.value)}
              className="rounded border border-gray-300 px-3 py-2 text-sm"
            >
              <option value="">— pick a client to select all its places —</option>
              {clientNames.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          </div>
        )}

        <div className="flex flex-col gap-1">
          <label className="text-sm font-medium text-gray-700">Locations (empty = all)</label>
          <div className="max-h-40 overflow-y-auto rounded border border-gray-300 px-3 py-2 text-sm space-y-1 min-w-[200px]">
            {narrowing && narrowed.sites.length === 0 && <p className="text-gray-400">No sites match.</p>}
            {narrowed.sites.map((l) => (
              <label key={l} className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={locations.includes(l)}
                  onChange={() => toggleLocation(l)}
                />
                {l}
              </label>
            ))}
          </div>
        </div>

        <div className="flex flex-col gap-1">
          <label className="text-sm font-medium text-gray-700">Employees (empty = all)</label>
          <div className="max-h-40 overflow-y-auto rounded border border-gray-300 px-3 py-2 text-sm space-y-1 min-w-[200px]">
            {narrowing && narrowed.workers.length === 0 && <p className="text-gray-400">No workers match.</p>}
            {narrowed.workers.map((w) => (
              <label key={w.phone} className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={employeePhones.includes(w.phone)}
                  onChange={() => toggleEmployee(w.phone)}
                />
                {w.name}
              </label>
            ))}
          </div>
        </div>

        <button
          onClick={generate}
          disabled={busy}
          className="rounded bg-gray-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
        >
          {busy ? 'Generating…' : 'Generate'}
        </button>
      </div>

      {droppedNote && (
        <div role="status" className="rounded border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          {droppedNote}
        </div>
      )}

      {/* A place that counts no Shabbat hours although people worked in the usual window: probably forgotten. */}
      {premiumCheck.length > 0 && (
        <div role="status" className="rounded border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          <p>
            Hours worked Fri 16:00 – Sun 04:00 at places where Shabbat hours are off (they are paid as regular hours; this note only warns):
          </p>
          <ul className="mt-1 list-disc pl-5">
            {premiumCheck.map((p) => (
              <li key={p.site}>
                <Link href={`/admin/places/${encodeURIComponent(p.site)}/edit`} className="underline"><bdi>{p.site}</bdi></Link>
                {`: ${formatHM(p.hours)} h in ${p.visits} visit${p.visits === 1 ? '' : 's'}`}
              </li>
            ))}
          </ul>
        </div>
      )}

      {comparable && (
        <div className="space-y-2">
          <p className="text-xs text-gray-500">
            {type === 'payroll'
              ? 'Hours are counted by check-ins, the same way as in the spreadsheet reports: each place’s shift-time rounding (times to the nearest minute) and its Shabbat and holiday hours. Payroll pays the Shabbat and holiday hours at the place’s coefficient.'
              : 'The rounding set on a place or a worker is not used here: it applies to Payroll and to the Hebrew spreadsheets.'}
          </p>
          <label className="flex items-center gap-2 text-sm text-gray-700">
            <input type="checkbox" checked={compare} onChange={(e) => setCompare(e.target.checked)} />
            Compare with the hours saved at check-out
          </label>
          {compare && (
            <p className="text-xs text-gray-500">
              Adds the hours the system used to add up (saved at check-out) and the difference{type === 'payroll' ? ', and the pay by those hours' : ''}, so you can see what changed.
            </p>
          )}
        </div>
      )}

      {error && (
        <div className="rounded border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      )}

      {downloadedFile && (
        <div className="rounded border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-800">
          Downloaded <strong>{downloadedFile}</strong>
        </div>
      )}

      {result && (
        <div className="space-y-4">
          {result.tab && (
            <div className="rounded border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-800">
              Written to sheet tab <strong>{result.tab}</strong>
            </div>
          )}

          <div className="flex flex-wrap gap-3">
            <button
              onClick={() => downloadTableXlsx(result.request)}
              disabled={busy}
              className="rounded bg-gray-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
            >
              Download spreadsheet (.xlsx)
            </button>
            <button
              onClick={() => downloadCsv(`${result.name}.csv`, result.header, result.rows)}
              className="rounded border border-gray-300 bg-white px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50"
            >
              Download CSV
            </button>
          </div>

          {rounded.size > 0 && (
            <p className="flex items-center gap-2 text-xs text-gray-600">
              <span aria-hidden className="inline-block h-4 w-6 rounded border border-amber-200 bg-amber-100" />
              Time changed by rounding; the recorded time is in “Rounded from”.
            </p>
          )}

          <div className="overflow-x-auto rounded border border-gray-200">
            <table className="min-w-full divide-y divide-gray-200 text-sm">
              <thead className="bg-gray-50">
                <tr>
                  {result.header.map((h) => (
                    <th
                      key={h}
                      className="px-4 py-2 text-left text-xs font-semibold uppercase tracking-wide text-gray-600"
                    >
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100 bg-white">
                {result.rows.length === 0 ? (
                  <tr>
                    <td
                      colSpan={result.header.length}
                      className="px-4 py-4 text-center text-gray-400"
                    >
                      No data
                    </td>
                  </tr>
                ) : (
                  result.rows.map((row, i) => (
                    <tr key={i} className={result.marks?.total && i === result.rows.length - 1 ? 'bg-gray-50 font-semibold' : undefined}>
                      {row.map((cell, j) => (
                        <td
                          key={j}
                          className={`px-4 py-2 ${result.marks ? 'whitespace-nowrap' : ''} ${noRecord.has(i) ? 'text-red-700' : 'text-gray-700'} ${rounded.has(`${i}:${j}`) ? 'bg-amber-100' : ''}`}
                        >
                          {cell}
                        </td>
                      ))}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
