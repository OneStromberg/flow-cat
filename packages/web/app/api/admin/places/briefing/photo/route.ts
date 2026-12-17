import { requireManagerOrAdmin } from '../../../../../../lib/session';
import { saveBriefingPhoto, briefingPhotoUrl } from '../../../../../../lib/briefing-media';

export const runtime = 'nodejs';

/** Uploads one briefing photo (a compressed image as a data URL) and returns its stored name and a link to show it. */
export async function POST(req: Request) {
  const admin = await requireManagerOrAdmin();
  if (!admin) return Response.json({ error: 'unauthorized' }, { status: 401 });

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: 'bad json' }, { status: 400 });
  }
  const r = await saveBriefingPhoto((body as { dataUrl?: unknown } | null)?.dataUrl);
  if (!r.ok) return Response.json({ error: r.error }, { status: 400 });
  return Response.json({ ok: true, name: r.name, url: await briefingPhotoUrl(r.name) });
}
