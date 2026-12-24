import { listLeave } from '@scourage/worklog-core';
import { POST as current } from '../../admin/leave/route';
import { getGateway } from '../../../../lib/sheets';
import { v2Route } from '../../../../lib/v2/gate';
import { heldTesters } from '../../../../lib/v2/held';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Approve or decline a leave request (managers only, checked inside).
 * Leave asked for by phone also frees real shifts and offers them to guards. While messages are held those offers
 * would vanish and the decision cannot be repeated, so in test mode it is refused here.
 */
export const POST = v2Route(async (req) => {
  if (heldTesters()) {
    const b = (await req.clone().json().catch(() => null)) as { id?: unknown } | null;
    const leave = (await listLeave(getGateway(), {})).find((l) => l.id === b?.id);
    if (leave?.createdBy?.startsWith('call:')) return Response.json({ error: 'phone leave' }, { status: 409 });
  }
  return current(req);
});
