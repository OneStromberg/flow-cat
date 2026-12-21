/**
 * What a worker needs to know about a site (the handover briefing, "חפיפה"): how to get in, where to scan the QR
 * codes, the patrol route, anything else, plus photos and a video link. Stored as JSON in one Places column.
 */
export interface BriefingPhoto {
  /** Storage object name (see the web app's briefing media helper). */
  name: string;
  caption: string;
}

export interface SiteBriefing {
  howToGetIn: string;
  qrPoints: string;
  patrol: string;
  other: string;
  /** A link to a video (for example a shared Drive or YouTube link). */
  videoUrl: string;
  photos: BriefingPhoto[];
}

export const MAX_BRIEFING_PHOTOS = 12;
export const MAX_BRIEFING_TEXT = 4000;
const MAX_CAPTION = 200;
const MAX_CELL = 45000; // a sheet cell holds 50,000 characters
export const BRIEFING_PHOTO_NAME = /^briefing\/[A-Za-z0-9_-]{6,64}\.jpg$/;

export const EMPTY_BRIEFING: SiteBriefing = { howToGetIn: '', qrPoints: '', patrol: '', other: '', videoUrl: '', photos: [] };

const text = (v: unknown, max = MAX_BRIEFING_TEXT) => (typeof v === 'string' ? v.replace(/\r\n/g, '\n').trim().slice(0, max) : '');

/** Reads the stored JSON; anything unreadable is an empty briefing. */
export function parseBriefing(json: string | undefined | null): SiteBriefing {
  if (!json || !json.trim()) return { ...EMPTY_BRIEFING, photos: [] };
  try {
    const o = JSON.parse(json) as Record<string, unknown>;
    const photos = Array.isArray(o.photos)
      ? o.photos
          .map((p) => ({ name: text((p as { name?: unknown })?.name, 200), caption: text((p as { caption?: unknown })?.caption, MAX_CAPTION) }))
          .filter((p) => BRIEFING_PHOTO_NAME.test(p.name))
          .slice(0, MAX_BRIEFING_PHOTOS)
      : [];
    return {
      howToGetIn: text(o.howToGetIn), qrPoints: text(o.qrPoints), patrol: text(o.patrol), other: text(o.other),
      videoUrl: text(o.videoUrl, 500), photos,
    };
  } catch {
    return { ...EMPTY_BRIEFING, photos: [] };
  }
}

export function isBriefingEmpty(b: SiteBriefing): boolean {
  return !b.howToGetIn && !b.qrPoints && !b.patrol && !b.other && !b.videoUrl && b.photos.length === 0;
}

/** JSON for the sheet cell; '' for an empty briefing. */
export function serializeBriefing(b: SiteBriefing): string {
  return isBriefingEmpty(b) ? '' : JSON.stringify(b);
}

/** Checks an admin's submission and returns the clean briefing, or the field errors. */
export function validateBriefing(input: unknown): { ok: true; value: SiteBriefing } | { ok: false; errors: Record<string, string> } {
  const o = (input ?? {}) as Record<string, unknown>;
  const errors: Record<string, string> = {};
  for (const k of ['howToGetIn', 'qrPoints', 'patrol', 'other'] as const) {
    if (typeof o[k] === 'string' && (o[k] as string).trim().length > MAX_BRIEFING_TEXT) errors[k] = `Keep it under ${MAX_BRIEFING_TEXT} characters`;
  }
  const videoUrl = text(o.videoUrl, 500);
  if (videoUrl && !/^https?:\/\/\S+$/i.test(videoUrl)) errors.videoUrl = 'Enter a link that starts with http:// or https://';
  const rawPhotos = Array.isArray(o.photos) ? o.photos : [];
  if (rawPhotos.length > MAX_BRIEFING_PHOTOS) errors.photos = `At most ${MAX_BRIEFING_PHOTOS} photos`;
  const photos: BriefingPhoto[] = [];
  for (const p of rawPhotos) {
    const name = text((p as { name?: unknown })?.name, 200);
    if (!BRIEFING_PHOTO_NAME.test(name)) { errors.photos = 'A photo is not valid — upload it again'; break; }
    photos.push({ name, caption: text((p as { caption?: unknown })?.caption, MAX_CAPTION) });
  }
  const value: SiteBriefing = {
    howToGetIn: text(o.howToGetIn), qrPoints: text(o.qrPoints), patrol: text(o.patrol), other: text(o.other), videoUrl, photos,
  };
  if (!errors.photos && serializeBriefing(value).length > MAX_CELL) errors.other = 'The briefing is too long';
  return Object.keys(errors).length ? { ok: false, errors } : { ok: true, value };
}
