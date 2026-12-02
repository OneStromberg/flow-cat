import { redirect } from 'next/navigation';
import { requireAdmin } from '../../../lib/session';
import { SmsClient } from './sms-client';

export const dynamic = 'force-dynamic';

export default async function SmsPage() {
  if (!(await requireAdmin())) redirect('/admin');
  return <SmsClient />;
}
