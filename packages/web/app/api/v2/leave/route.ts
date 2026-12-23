import { POST as current } from '../../admin/leave/route';
import { v2Route } from '../../../../lib/v2/gate';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Approve or decline a leave request (managers only, checked inside). */
export const POST = v2Route(current);
