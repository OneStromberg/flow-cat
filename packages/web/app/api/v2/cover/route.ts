import { getGateway, COMPANY_TZ } from '../../../../lib/sheets';
import { requireManagerOrAdmin } from '../../../../lib/session';
import { v2Route } from '../../../../lib/v2/gate';
import { askCover, assignCover, eligibleForCover } from '../../../../lib/v2/cover';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');

/** Find cover: list who is free, offer the shift to several, or put one guard on it. */
export const POST = v2Route(async (req) => {
  const manager = await requireManagerOrAdmin();
  if (!manager) return Response.json({ error: 'forbidden' }, { status: 403 });
  const b = ((await req.json().catch(() => null)) ?? {}) as Record<string, unknown>;
  const instanceId = str(b.instanceId), replace = str(b.replace);
  if (!instanceId) return Response.json({ error: 'instanceId required' }, { status: 400 });
  try {
    const gw = getGateway();
    const r = b.action === 'list' ? await eligibleForCover(gw, instanceId, COMPANY_TZ)
      : b.action === 'ask' ? await askCover(gw, { instanceId, replace, phones: Array.isArray(b.phones) ? b.phones.map(str).filter(Boolean) : [], tz: COMPANY_TZ })
        : b.action === 'assign' ? await assignCover(gw, { instanceId, replace, phone: str(b.phone), by: manager.phone, tz: COMPANY_TZ })
          : null;
    if (!r) return Response.json({ error: 'bad action' }, { status: 400 });
    return Response.json(r, { status: r.ok ? 200 : 409 });
  } catch (err) {
    console.error('v2 cover failed:', err);
    return Response.json({ error: 'save failed' }, { status: 503 });
  }
});
