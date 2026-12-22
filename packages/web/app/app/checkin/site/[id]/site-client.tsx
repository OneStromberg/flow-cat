'use client';

import { useState } from 'react';
import Link from 'next/link';
import { t, tf, type Lang } from '../../../../../lib/i18n/strings';
import { fmtDay, minusMinutes } from '../../../../../lib/format-time';
import type { WorkerSite } from '../../../../../lib/data/worker-site';
import { ShiftInfo } from '../../shift-info';

const SECTIONS = [
  ['howToGetIn', 'briefing.howToGetIn'],
  ['qrPoints', 'briefing.qrPoints'],
  ['patrol', 'briefing.patrol'],
  ['other', 'briefing.other'],
] as const;

const HEADING = 'text-sm font-semibold uppercase tracking-wide text-gray-500';

interface Props {
  lang: Lang;
  shift: Omit<WorkerSite, 'briefing'>;
  text: Record<(typeof SECTIONS)[number][0], string>;
  videoUrl: string;
  photos: Array<{ url: string; caption: string }>;
}

/** Everything a worker needs to know about the site of one of their shifts. */
export function SiteClient({ lang, shift, text, videoUrl, photos }: Props) {
  const [zoom, setZoom] = useState<{ url: string; caption: string } | null>(null);
  const hasBriefing = SECTIONS.some(([k]) => text[k]) || photos.length > 0 || videoUrl;

  return (
    <main className="mx-auto max-w-md p-5">
      <Link href="/app/checkin" className="inline-block py-1 text-gray-600 underline">{t('site.back', lang)}</Link>
      <h1 className="mt-2 text-xl font-semibold"><bdi>{shift.place}</bdi></h1>
      <p className="mt-1 text-gray-700">{fmtDay(shift.date, lang)} · <span dir="ltr">{shift.start}–{shift.end}</span></p>
      {shift.role && <p className="text-gray-700"><bdi>{shift.role}</bdi></p>}
      {shift.arriveEarlyMins > 0 && (
        <p className="mt-1 font-medium text-sky-800">⏰ {tf('checkin.arriveEarly', lang, { mins: shift.arriveEarlyMins, time: minusMinutes(shift.start, shift.arriveEarlyMins) })}</p>
      )}
      <ShiftInfo info={shift} lang={lang} />

      {!hasBriefing && <p className="mt-5 rounded-lg bg-gray-100 px-3 py-3 text-gray-600">{shift.contactName ? tf('briefing.noneNamed', lang, { name: shift.contactName }) : t('briefing.none', lang)}</p>}

      {SECTIONS.map(([k, label]) =>
        text[k] ? (
          <section key={k} className="mt-5">
            <h2 className={HEADING}>{t(label, lang)}</h2>
            <p className="mt-1 whitespace-pre-wrap text-gray-900" dir="auto">{text[k]}</p>
          </section>
        ) : null,
      )}

      {photos.length > 0 && (
        <section className="mt-5">
          <h2 className={HEADING}>{t('briefing.photos', lang)}</h2>
          <div className="mt-2 grid grid-cols-3 gap-2">
            {photos.map((p, i) => (
              <button key={i} type="button" onClick={() => setZoom(p)} className="aspect-square overflow-hidden rounded-lg bg-gray-100">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={p.url} alt={p.caption || shift.place} className="h-full w-full object-cover" loading="lazy" />
              </button>
            ))}
          </div>
        </section>
      )}

      {videoUrl && (
        <a href={videoUrl} target="_blank" rel="noopener noreferrer"
          className="mt-5 block rounded-lg border border-gray-300 bg-white px-4 py-3 text-center font-medium text-gray-900">
          ▶ {t('briefing.video', lang)}
        </a>
      )}

      {zoom && (
        <div className="fixed inset-0 z-30 flex flex-col items-center justify-center bg-black/90 p-4" role="dialog" aria-modal="true" onClick={() => setZoom(null)}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={zoom.url} alt={zoom.caption} className="max-h-[80vh] max-w-full object-contain" />
          {zoom.caption && <p className="mt-3 text-center text-white" dir="auto">{zoom.caption}</p>}
          <button type="button" className="mt-4 rounded-lg bg-white px-5 py-2 font-medium text-gray-900" onClick={() => setZoom(null)}>{t('briefing.close', lang)}</button>
        </div>
      )}
    </main>
  );
}
