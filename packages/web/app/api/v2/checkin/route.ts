import { POST as current } from '../../checkin/route';
import { v2Route } from '../../../../lib/v2/gate';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Check in and out: the current app's rules, unchanged. */
export const POST = v2Route(current);
