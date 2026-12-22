import { AdminNav } from './admin-nav';
import { requireManagerOrAdmin } from '../../lib/session';
import { requestLang } from '../../lib/request-lang';
import { NotificationsOptin } from '../components/notifications-optin';

export const dynamic = 'force-dynamic';

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const worker = await requireManagerOrAdmin();
  const role = worker?.role ?? 'worker';
  const lang = await requestLang(worker);
  return (
    <div className="pb-20">
      <div className="relative px-4 pt-3">
        <NotificationsOptin lang={lang} showTest corner />
      </div>
      {children}
      <AdminNav role={role} />
    </div>
  );
}
