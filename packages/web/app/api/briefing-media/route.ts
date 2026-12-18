import { requireWorker } from '../../../lib/session';
import { devBriefingPhoto } from '../../../lib/briefing-media';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Development only (STORAGE_BACKEND=memory): serves the briefing photos kept in server memory. */
export async function GET(req: Request) {
  const worker = await requireWorker();
  if (!worker) return Response.json({ error: 'unauthorized' }, { status: 401 });
  const photo = devBriefingPhoto(new URL(req.url).searchParams.get('name') ?? '');
  if (!photo) return Response.json({ error: 'not found' }, { status: 404 });
  return new Response(new Uint8Array(photo.buffer), { headers: { 'Content-Type': photo.contentType, 'Cache-Control': 'private, max-age=300' } });
}
