'use client';

import { useState } from 'react';
import { t, type Lang } from '../../../lib/i18n/strings';

export interface BriefingCard {
  place: string;
  address: string;
  wazeUrl: string;
  mapsUrl: string;
  nextShift: { date: string; start: string; end: string } | null;
  text: { howToGetIn: string; qrPoints: string; patrol: string; other: string };
  videoUrl: string;
  photos: Array<{ url: string; caption: string }>;
}

const LOCALE: Record<Lang, string> = { ru: 'ru-RU', en: 'en-GB', he: 'he-IL' };

function fmtDay(date: string, lang: Lang): string {
  return new Intl.DateTimeFormat(LOCALE[lang], { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }).format(new Date(`${date}T12:00:00Z`));
}

const SECTIONS = [
  ['howToGetIn', 'briefing.howToGetIn'],
  ['qrPoints', 'briefing.qrPoints'],
  ['patrol', 'briefing.patrol'],
  ['other', 'briefing.other'],
] as const;

/** The handover briefing of every site the worker has a current or upcoming shift at. */
export function BriefingClient({ lang, cards }: { lang: Lang; cards: BriefingCard[] }) {
  const [zoom, setZoom] = useState<{ url: string; caption: string } | null>(null);

  return (
    <main className="mx-auto max-w-md p-5">
      <h1 className="text-xl font-semibold">{t('briefing.title', lang)}</h1>

      {cards.length === 0 && <p className="mt-6 text-lg text-gray-700">{t('briefing.empty', lang)}</p>}

      <div className="mt-5 space-y-5">
        {cards.map((c) => {
          const hasContent = SECTIONS.some(([k]) => c.text[k]) || c.photos.length > 0 || c.videoUrl;
          return (
            <section key={c.place} className="rounded-xl border border-gray-200 bg-white p-4">
              <h2 className="text-lg font-semibold text-gray-900">{c.place}</h2>
              {c.nextShift && (
                <p className="mt-1 text-sm text-gray-600">
                  {t('briefing.nextShift', lang)}: {fmtDay(c.nextShift.date, lang)} · <span dir="ltr">{c.nextShift.start}–{c.nextShift.end}</span>
                </p>
              )}
              {(c.address || c.wazeUrl || c.mapsUrl) && (
                <div className="mt-2 text-sm text-gray-700">
                  {c.address && <div>{c.address}</div>}
                  <div className="flex gap-4">
                    {c.wazeUrl && <a href={c.wazeUrl} target="_blank" rel="noreferrer" className="text-blue-700 underline">{t('checkin.waze', lang)}</a>}
                    {c.mapsUrl && <a href={c.mapsUrl} target="_blank" rel="noreferrer" className="text-blue-700 underline">{t('checkin.maps', lang)}</a>}
                  </div>
                </div>
              )}

              {!hasContent && <p className="mt-4 rounded-lg bg-gray-100 px-3 py-3 text-gray-600">{t('briefing.none', lang)}</p>}

              {SECTIONS.map(([k, label]) =>
                c.text[k] ? (
                  <div key={k} className="mt-4">
                    <h3 className="text-sm font-semibold uppercase tracking-wide text-gray-500">{t(label, lang)}</h3>
                    <p className="mt-1 whitespace-pre-wrap text-gray-900">{c.text[k]}</p>
                  </div>
                ) : null,
              )}

              {c.photos.length > 0 && (
                <div className="mt-4">
                  <h3 className="text-sm font-semibold uppercase tracking-wide text-gray-500">{t('briefing.photos', lang)}</h3>
                  <div className="mt-2 grid grid-cols-3 gap-2">
                    {c.photos.map((p, i) => (
                      <button key={i} type="button" onClick={() => setZoom(p)} className="aspect-square overflow-hidden rounded-lg bg-gray-100">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={p.url} alt={p.caption || c.place} className="h-full w-full object-cover" loading="lazy" />
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {c.videoUrl && (
                <a href={c.videoUrl} target="_blank" rel="noopener noreferrer"
                  className="mt-4 block rounded-lg border border-gray-300 bg-white px-4 py-3 text-center font-medium text-gray-900">
                  ▶ {t('briefing.video', lang)}
                </a>
              )}
            </section>
          );
        })}
      </div>

      {zoom && (
        <div className="fixed inset-0 z-30 flex flex-col items-center justify-center bg-black/90 p-4" role="dialog" aria-modal="true" onClick={() => setZoom(null)}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={zoom.url} alt={zoom.caption} className="max-h-[80vh] max-w-full object-contain" />
          {zoom.caption && <p className="mt-3 text-center text-white">{zoom.caption}</p>}
          <button type="button" className="mt-4 rounded-lg bg-white px-5 py-2 font-medium text-gray-900" onClick={() => setZoom(null)}>{t('briefing.close', lang)}</button>
        </div>
      )}
    </main>
  );
}
