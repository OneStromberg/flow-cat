import { POST as current } from '../../checkin/help/route';
import { v2Route } from '../../../../lib/v2/gate';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** "Tell my manager" and "I'm late": the current app's handler. */
export const POST = v2Route(current);
