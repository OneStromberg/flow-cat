function isoInTz(d: Date, tz: string): string {
  // en-CA formats as YYYY-MM-DD
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(d);
}

export function todayISO(tz: string, now: Date = new Date()): string {
  return isoInTz(now, tz);
}

export function yesterdayISO(tz: string, now: Date = new Date()): string {
  return isoInTz(new Date(now.getTime() - 86_400_000), tz);
}

export function resolveTypedDate(
  s: string,
  tz: string,
  now: Date = new Date(),
): { ok: true; iso: string } | { ok: false; reason: 'invalid' | 'future' } {
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec((s ?? '').trim());
  if (!m) return { ok: false, reason: 'invalid' };
  const day = Number(m[1]);
  const mon = Number(m[2]);
  const yr = Number(m[3]);
  if (mon < 1 || mon > 12 || day < 1 || day > 31) return { ok: false, reason: 'invalid' };
  const iso = `${yr}-${String(mon).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  const dt = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(dt.getTime())) return { ok: false, reason: 'invalid' };
  // round-trip guard catches overflow like 31/02
  if (isoInTz(dt, 'UTC') !== iso) return { ok: false, reason: 'invalid' };
  if (iso > todayISO(tz, now)) return { ok: false, reason: 'future' };
  return { ok: true, iso };
}

function wallClockISO(d: Date, tz: string): string {
  const p = new Intl.DateTimeFormat('en-CA', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  })
    .formatToParts(d)
    .reduce(
      (a, x) => {
        (a as any)[x.type] = x.value;
        return a;
      },
      {} as Record<string, string>,
    );
  const hour = p.hour === '24' ? '00' : p.hour;
  return `${p.year}-${p.month}-${p.day}T${hour}:${p.minute}:${p.second}`;
}

// ponytail: ignores the once-a-year DST transition hour; not worth a tz lib for shift logic.
export function localWallClockToUTC(date: string, hhmm: string, tz: string): string {
  const asUTC = Date.parse(`${date}T${hhmm}:00Z`);
  if (Number.isNaN(asUTC)) return '';
  const probe = new Date(asUTC);
  const offset = Date.parse(wallClockISO(probe, tz) + 'Z') - Date.parse(wallClockISO(probe, 'UTC') + 'Z');
  return new Date(asUTC - offset).toISOString();
}

/** When a shift ends, as epoch ms. A shift whose end is before its start (22:00–06:00) ends the next day. */
export function shiftEndMs(date: string, start: string, end: string, tz: string): number {
  const [y, m, d] = date.split('-').map(Number);
  const endDate = end < start ? new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10) : date;
  return Date.parse(localWallClockToUTC(endDate, end, tz));
}
