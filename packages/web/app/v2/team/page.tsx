import { ManagerSoon } from '../manager-soon';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export default function Page() {
  return <ManagerSoon tab="team" comes="The new team page comes in release 3, with sites and archiving." links={[['/admin', 'Open current workers'], ['/admin/places', 'Open current places']]} />;
}
