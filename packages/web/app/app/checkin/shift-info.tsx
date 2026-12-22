import Link from 'next/link';
import { t, type Lang } from '../../../lib/i18n/strings';
import type { PlaceInfo } from '../../../lib/data/place-info';

const NAV_LINK = 'rounded-lg border border-gray-300 bg-white px-4 py-2 font-medium text-blue-700';

/** Where the shift is, who to contact there and what to know: only the fields that are filled in. */
export function ShiftInfo({ info, lang }: { info: PlaceInfo & { instructions: string }; lang: Lang }) {
  const { address, contactName, contactPhone, wazeUrl, mapsUrl, instructions } = info;
  if (!address && !contactName && !contactPhone && !wazeUrl && !mapsUrl && !instructions) return null;
  return (
    <div className="mt-3 space-y-2 text-gray-700">
      {address && <div><span className="font-medium">{t('checkin.address', lang)}: </span><bdi>{address}</bdi></div>}
      {(wazeUrl || mapsUrl) && (
        <div className="flex flex-wrap gap-2">
          {wazeUrl && <a href={wazeUrl} target="_blank" rel="noreferrer" className={NAV_LINK}>{t('checkin.waze', lang)}</a>}
          {mapsUrl && <a href={mapsUrl} target="_blank" rel="noreferrer" className={NAV_LINK}>{t('checkin.maps', lang)}</a>}
        </div>
      )}
      {(contactName || contactPhone) && (
        <div>
          <span className="font-medium">{t('checkin.contact', lang)}: </span><bdi>{contactName}</bdi>{contactName && contactPhone ? ' · ' : ''}
          {contactPhone && <a href={`tel:${contactPhone.replace(/[^\d+]/g, '')}`} className="text-blue-700 underline" dir="ltr">{contactPhone}</a>}
        </div>
      )}
      {instructions && <div className="whitespace-pre-wrap"><span className="font-medium">{t('checkin.instructions', lang)}: </span><bdi>{instructions}</bdi></div>}
    </div>
  );
}

/** Opens the page of the shift's site: how to get in, patrol, photos, video. */
export function SiteLink({ instanceId, lang }: { instanceId: string; lang: Lang }) {
  return (
    <Link href={`/app/checkin/site/${encodeURIComponent(instanceId)}`}
      className="mt-3 block rounded-lg border border-gray-300 bg-white px-4 py-3 text-center text-base font-medium text-gray-900">
      🧭 {t('site.open', lang)}
    </Link>
  );
}
