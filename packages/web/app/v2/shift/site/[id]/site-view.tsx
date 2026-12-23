'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import type { WorkerSite } from '../../../../../lib/data/worker-site';
import { t, tf, type Lang } from '../../../../../lib/i18n/strings';
import { fmtDay, minusMinutes } from '../../../../../lib/format-time';
import { g } from '../../../../../lib/v2/strings';
import { Icon, telHref } from '../../../ui';
import { GuardTabs } from '../../guard-tabs';

const SECTIONS = [['howToGetIn', 'briefing.howToGetIn'], ['qrPoints', 'briefing.qrPoints'], ['patrol', 'briefing.patrol'], ['other', 'briefing.other']] as const;
interface Photo { url: string; caption: string }

/** Everything a guard needs to know about the site of one of their shifts. Empty parts are left out. */
export function SiteView({ lang, manager, shift, text, photos, videoUrl }: {
  lang: Lang; manager: boolean; shift: Omit<WorkerSite, 'briefing'>; text: Record<(typeof SECTIONS)[number][0], string>; photos: Photo[]; videoUrl: string;
}) {
  const [zoom, setZoom] = useState<Photo | null>(null);
  const none = !SECTIONS.some(([k]) => text[k]) && !photos.length && !videoUrl;
  return (
    <div className="guard" dir={lang === 'he' ? 'rtl' : 'ltr'} lang={lang}>
      <main className="page">
        <Link href="/v2/shift" className="back"><Icon name="chev" />{g('shift', lang)}</Link>
        <div>
          <h1><bdi>{shift.place}</bdi></h1>
          <p className="txt"><bdi>{shift.address}</bdi></p>
        </div>
        {(shift.wazeUrl || shift.mapsUrl) && (
          <div className="pair">
            {shift.wazeUrl && <a className="btn soft" href={shift.wazeUrl} target="_blank" rel="noreferrer"><Icon name="route" /><span>{t('checkin.waze', lang)}</span></a>}
            {shift.mapsUrl && <a className="btn soft" href={shift.mapsUrl} target="_blank" rel="noreferrer"><Icon name="pin" /><span>{t('checkin.maps', lang)}</span></a>}
          </div>
        )}
        {(shift.contactName || shift.contactPhone) && (
          <div className="who">
            <div><b><bdi>{shift.contactName || shift.contactPhone}</bdi></b><small>{g('contactHere', lang)}</small></div>
            {shift.contactPhone && <a className="btn out" href={telHref(shift.contactPhone)} aria-label={shift.contactName ? tf('checkin.callNamed', lang, { name: shift.contactName }) : t('checkin.callManager', lang)}><Icon name="phone" /><span dir="ltr" className="nw">{shift.contactPhone}</span></a>}
          </div>
        )}
        <div className="line"><Icon name="clock" /><span>{fmtDay(shift.date, lang)}, <span dir="ltr" className="nw">{shift.start}–{shift.end}</span>{shift.arriveEarlyMins > 0 && <><br />{g('beThere', lang, { time: minusMinutes(shift.start, shift.arriveEarlyMins) })}</>}</span></div>
        {shift.instructions && <section><h2>{t('checkin.instructions', lang)}</h2><p className="txt" dir="auto">{shift.instructions}</p></section>}
        {SECTIONS.map(([k, label]) => text[k] && <section key={k}><h2>{t(label, lang)}</h2><p className="txt" dir="auto">{text[k]}</p></section>)}
        {none && <p className="txt">{shift.contactName ? tf('briefing.noneNamed', lang, { name: shift.contactName }) : t('briefing.none', lang)}</p>}
        {photos.length > 0 && (
          <section>
            <h2>{t('briefing.photos', lang)}</h2>
            <div className="pics">
              {photos.map((p) => (
                <button key={p.url} type="button" onClick={() => setZoom(p)}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={p.url} alt={p.caption || shift.place} loading="lazy" /><span dir="auto">{p.caption}</span>
                </button>
              ))}
            </div>
          </section>
        )}
        {videoUrl && <a className="btn soft" href={videoUrl} target="_blank" rel="noopener noreferrer"><Icon name="play" /><span>{t('briefing.video', lang)}</span></a>}
      </main>
      <div className="foot"><GuardTabs lang={lang} manager={manager} /></div>
      {zoom && <Zoom photo={zoom} close={g('close', lang)} onClose={() => setZoom(null)} />}
    </div>
  );
}

function Zoom({ photo, close, onClose }: { photo: Photo; close: string; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { if (ref.current && !ref.current.open) ref.current.showModal(); }, []);
  return (
    <dialog ref={ref} className="zoom" onClose={onClose} onClick={onClose}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={photo.url} alt={photo.caption} />
      {photo.caption && <p dir="auto">{photo.caption}</p>}
      <button type="button" className="btn soft">{close}</button>
    </dialog>
  );
}
