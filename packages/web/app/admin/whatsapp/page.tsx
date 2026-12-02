import { redirect } from 'next/navigation';
import { requireAdmin } from '../../../lib/session';
import { WhatsappClient } from './whatsapp-client';

export const dynamic = 'force-dynamic';

export default async function WhatsappPage() {
  if (!(await requireAdmin())) redirect('/admin');
  return <WhatsappClient />;
}
