import { redirect } from 'next/navigation';
import { isManager, requireV2Worker } from '../../../lib/v2/gate';
import { TodayClient } from './today-client';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export default async function TodayPage() {
  const worker = await requireV2Worker();
  if (!isManager(worker)) redirect('/v2/shift');
  return <TodayClient name={worker.name} role={worker.role === 'admin' ? 'Admin' : 'Manager'} />;
}
