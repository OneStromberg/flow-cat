import { randomUUID } from 'node:crypto';
import { decodeDataUrl, photoStorageConfigured, storeObject, signedReadUrl } from './gcs';

/**
 * Photos of the site briefing. In production they go to the private photo bucket and are shown through
 * short-lived signed links. With STORAGE_BACKEND=memory (local development) they stay in this server's memory
 * and are served by /api/briefing-media, so the feature can be tried without a bucket.
 */

const MAX_BYTES = 2.5 * 1024 * 1024;
const ALLOWED = new Set(['image/jpeg', 'image/png', 'image/webp']);

type Dev = Map<string, { buffer: Buffer; contentType: string }>;
const g = globalThis as unknown as { __briefingDevPhotos?: Dev };
const devPhotos: Dev = (g.__briefingDevPhotos ??= new Map());

const devMode = () => process.env.STORAGE_BACKEND === 'memory';

/** Checks an uploaded data URL and returns the bytes, or what is wrong with it. */
export function checkPhotoUpload(dataUrl: unknown): { ok: true; buffer: Buffer; contentType: string } | { ok: false; error: string } {
  if (typeof dataUrl !== 'string') return { ok: false, error: 'No photo' };
  const decoded = decodeDataUrl(dataUrl);
  if (!decoded) return { ok: false, error: 'This is not an image' };
  if (!ALLOWED.has(decoded.contentType)) return { ok: false, error: 'Use a JPEG, PNG or WebP photo' };
  if (decoded.buffer.length > MAX_BYTES) return { ok: false, error: 'The photo is too large (over 2.5 MB)' };
  if (decoded.buffer.length === 0) return { ok: false, error: 'The photo is empty' };
  return { ok: true, ...decoded };
}

export async function saveBriefingPhoto(dataUrl: unknown): Promise<{ ok: true; name: string } | { ok: false; error: string }> {
  const checked = checkPhotoUpload(dataUrl);
  if (!checked.ok) return checked;
  const name = `briefing/${randomUUID().replace(/-/g, '').slice(0, 20)}.jpg`;
  if (photoStorageConfigured()) {
    return (await storeObject(name, checked.buffer, checked.contentType)) ? { ok: true, name } : { ok: false, error: 'Could not store the photo. Try again.' };
  }
  if (devMode()) {
    devPhotos.set(name, { buffer: checked.buffer, contentType: checked.contentType });
    return { ok: true, name };
  }
  return { ok: false, error: 'Photo storage is not configured on this server' };
}

/** A link the browser can load the photo from ('' when it is not available). */
export async function briefingPhotoUrl(name: string): Promise<string> {
  if (devPhotos.has(name)) return `/api/briefing-media?name=${encodeURIComponent(name)}`;
  return photoStorageConfigured() ? signedReadUrl(name) : '';
}

/** Development only: the stored bytes of a photo. */
export function devBriefingPhoto(name: string): { buffer: Buffer; contentType: string } | null {
  return devMode() ? (devPhotos.get(name) ?? null) : null;
}
