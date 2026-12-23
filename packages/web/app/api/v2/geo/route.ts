import { POST as current } from '../../geo/ping/route';
import { v2Route } from '../../../../lib/v2/gate';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Location ping during an open shift. */
export const POST = v2Route(current);
