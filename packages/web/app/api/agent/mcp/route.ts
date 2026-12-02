import { timingSafeEqual } from 'node:crypto';
import { getGateway, COMPANY_TZ } from '../../../../lib/sheets';
import { handleMcp } from '../../../../lib/agent/tools';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** MCP endpoint for the Hermes agent (Bearer AGENT_SECRET). Stateless JSON-RPC; no SSE stream. */
function authorized(req: Request): boolean {
  const secret = process.env.AGENT_SECRET ?? '';
  const got = Buffer.from(req.headers.get('authorization') ?? '');
  const want = Buffer.from(`Bearer ${secret}`);
  return secret.length >= 32 && got.length === want.length && timingSafeEqual(got, want);
}

export async function POST(req: Request) {
  if (!authorized(req)) return Response.json({ error: 'unauthorized' }, { status: 401 });
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return Response.json({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'parse error' } }, { status: 400 });
  }
  const gw = getGateway();
  if (Array.isArray(body)) {
    const out = (await Promise.all(body.map((m) => handleMcp(gw, m, COMPANY_TZ)))).filter(Boolean);
    return out.length ? Response.json(out) : new Response(null, { status: 202 });
  }
  const out = await handleMcp(gw, body as Parameters<typeof handleMcp>[1], COMPANY_TZ);
  return out ? Response.json(out) : new Response(null, { status: 202 });
}

/** No server-initiated stream. */
export async function GET() {
  return new Response(null, { status: 405, headers: { Allow: 'POST' } });
}
