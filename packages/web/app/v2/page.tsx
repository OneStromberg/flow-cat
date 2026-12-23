import { redirect } from 'next/navigation';
import { isManager, requireV2Worker } from '../../lib/v2/gate';

export const dynamic = 'force-dynamic';

export default async function V2Home() {
  redirect(isManager(await requireV2Worker()) ? '/v2/today' : '/v2/shift');
}
