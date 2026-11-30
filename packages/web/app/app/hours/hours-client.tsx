'use client';

import Link from 'next/link';
import useSWR from 'swr';
import { questionToWidget } from '../../../lib/form-widgets';
import { EntryForm } from '../entry-form';
import { t, tf, fmtHours, DEFAULT_LANG, type Lang } from '../../../lib/i18n/strings';
import type { HoursData, HoursRow } from '../../../lib/data/worker-hours';
import { swrFetcher } from '../../../lib/swr-fetcher';
import { useHydrated } from '../../../lib/swr-session-cache';


export function HoursClient({ lang = DEFAULT_LANG }: { lang?: Lang }) {
  const { data } = useSWR<HoursData>('/api/worker/hours', swrFetcher);
  const hydrated = useHydrated();

  // `!data.rows`: a copy cached by an older app version — wait for fresh data instead of crashing.
  if (!data || !hydrated || !data.rows) {
    return (
      <main className="mx-auto max-w-md p-5" aria-busy="true" aria-live="polite">
        <div className="animate-pulse space-y-4">
          <div className="h-6 w-1/2 rounded bg-gray-200" />
          <div className="space-y-2">
            <div className="h-16 rounded-lg bg-gray-200" />
            <div className="h-16 rounded-lg bg-gray-200" />
            <div className="h-16 rounded-lg bg-gray-200" />
          </div>
        </div>
      </main>
    );
  }

  const { questions, questionsValid, hasPlaces, places, rows, openHours, lockedHours, approvedUntil, today } = data;
  const open = rows.filter((x) => !x.locked);
  const locked = rows.filter((x) => x.locked);
  const card = (x: HoursRow) => (
    <li key={x.kind + x.id} className="rounded-xl border border-gray-200 bg-white p-4">
      <div className="flex items-baseline justify-between gap-3">
        <div className="min-w-0 font-semibold">{x.location || '—'}</div>
        {x.hours && <div className="shrink-0 font-semibold tabular-nums">{fmtHours(x.hours, lang)}</div>}
      </div>
      <div className="mt-1 text-gray-600 tabular-nums">
        {[fmtDate(x.date), [x.start, x.end].filter(Boolean).join('–')].filter(Boolean).join(' · ')}
      </div>
      {x.extra && <div className="mt-1 text-sm text-gray-500">{x.extra}</div>}
      <div className="mt-2 text-sm text-gray-500">{t(x.kind === 'shift' ? 'hours.bySystem' : 'hours.byHand', lang)}</div>
      {x.kind === 'entry' && !x.locked && (
        <Link className="mt-3 inline-block rounded-lg border border-gray-300 px-4 py-1.5 text-sm font-medium text-gray-900" href={`/app/edit/${x.id}`}>
          {t('common.edit', lang)}
        </Link>
      )}
    </li>
  );

  return (
    <main className="mx-auto max-w-md p-5">
      <h1 className="text-xl font-semibold">{t('hours.title', lang)}</h1>

      <section className="mt-6">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-gray-500">{t('hours.newEntry', lang)}</h2>
        {questionsValid && hasPlaces ? (
          <div className="mt-3">
            <EntryForm widgets={questions.map((q) => questionToWidget(q, { places }))} today={today} lang={lang} />
          </div>
        ) : (
          <p className="mt-3 text-sm text-gray-600">
            {!hasPlaces
              ? t('hours.noPlaces', lang)
              : t('hours.notSetUp', lang)}
          </p>
        )}
      </section>

      {/* Framed like the "approved" box below, so each group reads as one block. */}
      <section className="mt-8 rounded-xl border border-gray-200 bg-gray-50">
        <div className="p-4">
          <div className="flex items-baseline justify-between gap-3">
            <h2 className="font-semibold">{t('hours.currentCycle', lang)}</h2>
            <span className="shrink-0 font-semibold tabular-nums">{fmtHours(openHours, lang)}</span>
          </div>
          <p className="mt-1 text-sm text-gray-500">{t('hours.openHint', lang)}</p>
        </div>
        {open.length === 0 ? (
          <p className="px-4 pb-4 text-gray-600">{t('hours.noOpen', lang)}</p>
        ) : (
          <ul className="space-y-3 px-4 pb-4">{open.map(card)}</ul>
        )}
      </section>

      {locked.length > 0 && (
        <details className="mt-6 rounded-xl border border-gray-200 bg-gray-50">
          <summary className="cursor-pointer list-none p-4">
            <div className="flex items-baseline justify-between gap-3">
              <span className="font-semibold">🔒 {t('hours.approved', lang)}</span>
              <span className="shrink-0 font-semibold tabular-nums">{fmtHours(lockedHours, lang)}</span>
            </div>
            <div className="mt-1 text-sm text-gray-500">
              {approvedUntil ? tf('hours.approvedUntil', lang, { date: fmtDate(approvedUntil) }) : ''} {tf('hours.approvedCount', lang, { n: locked.length })}
            </div>
          </summary>
          <div className="space-y-3 px-4 pb-4">
            {byMonth(locked).map(([month, list]) => (
              <details key={month} className="rounded-xl border border-gray-200 bg-white">
                <summary className="flex cursor-pointer list-none items-baseline justify-between gap-3 p-4">
                  <span className="font-semibold">▸ {fmtMonth(month, lang)}</span>
                  <span className="shrink-0 tabular-nums text-gray-700">{fmtHours(list.reduce((t, x) => t + (parseFloat(x.hours) || 0), 0), lang)}</span>
                </summary>
                <ul className="space-y-3 px-3 pb-3">{list.map(card)}</ul>
              </details>
            ))}
          </div>
        </details>
      )}
    </main>
  );
}

/** 2026-06-22 → 22.06.2026 (how workers write dates). */
function fmtDate(iso: string | undefined): string {
  const m = (iso ?? '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return m ? `${m[3]}.${m[2]}.${m[1]}` : (iso ?? '');
}

/** Rows (already newest first) grouped by "YYYY-MM", newest month first. */
function byMonth(rows: HoursRow[]): Array<[string, HoursRow[]]> {
  const groups = new Map<string, HoursRow[]>();
  for (const r of rows) {
    const m = (r.date ?? '').slice(0, 7) || '—';
    groups.set(m, [...(groups.get(m) ?? []), r]);
  }
  return [...groups.entries()];
}

const MONTH_LOCALE: Record<Lang, string> = { ru: 'ru-RU', en: 'en-GB', he: 'he-IL' };

/** "2026-06" → "Июнь 2026" */
function fmtMonth(ym: string, lang: Lang): string {
  if (!/^\d{4}-\d{2}$/.test(ym)) return ym;
  const s = new Intl.DateTimeFormat(MONTH_LOCALE[lang], { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${ym}-15T12:00:00Z`));
  const clean = s.replace(/\s*г\.$/, ''); // ru adds "г." (year)
  return clean.charAt(0).toUpperCase() + clean.slice(1);
}
