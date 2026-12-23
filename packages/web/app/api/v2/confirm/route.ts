import { POST as current } from '../../shift/confirm/route';
import { v2Route } from '../../../../lib/v2/gate';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** "Are you coming?" for a coming shift. */
export const POST = v2Route(current);
