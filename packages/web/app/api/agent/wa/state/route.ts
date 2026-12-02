import { timingSafeEqual } from 'node:crypto';
import { getGateway } from '../../../../../lib/sheets';
import { handleWaState, parseWaStateBody } from '../../../../../lib/wa-state';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function authorized(req: Request): boolean {
  const secret = process.env.WA_LISTENER_SECRET ?? '';
  const got = Buffer.from(req.headers.get('authorization') ?? '');
  const want = Buffer.from(`Bearer ${secret}`);
  return secret.length >= 32 && got.length === want.length && timingSafeEqual(got, want);
}

/** WhatsApp listener heartbeat: status + which numbers are on WhatsApp in; the listen list out. */
export async function POST(req: Request) {
  if (!authorized(req)) return Response.json({ error: 'unauthorized' }, { status: 401 });
  const body = parseWaStateBody(await req.json().catch(() => null));
  if (!body) return Response.json({ error: 'bad state' }, { status: 400 });
  return Response.json(await handleWaState(getGateway(), body));
}
