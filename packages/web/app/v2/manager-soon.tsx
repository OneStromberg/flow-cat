import { redirect } from 'next/navigation';
import { isManager, requireV2Worker } from '../../lib/v2/gate';
import { messagesToAll } from '../../lib/v2/testers';
import { ManagerShell } from './manager-shell';
import { Cat } from './ui';

/** A manager's tab that is not redesigned yet: stays in /v2, says so, and offers the current page in a new tab. */
export async function ManagerSoon({ tab, comes, links }: { tab: 'schedule' | 'team' | 'hours'; comes: string; links: Array<[string, string]> }) {
  const worker = await requireV2Worker();
  if (!isManager(worker)) redirect('/v2/shift');
  return (
    <ManagerShell me={{ name: worker.name, role: worker.role === 'admin' ? 'Admin' : 'Manager', testMode: !messagesToAll() }} tab={tab}>
      <div className="card soon">
        <Cat mood="rest" fill="var(--brand)" eye="#fff" />
        <h2>Not redesigned yet</h2>
        <p>{comes} Until then, use the current page. It opens in a new tab, so you don’t lose your place here.</p>
        {links.map(([href, label], i) => <a key={href} className={`btn ${i ? 'soft' : 'pri'}`} href={href} target="_blank" rel="noreferrer">{label}</a>)}
      </div>
    </ManagerShell>
  );
}
