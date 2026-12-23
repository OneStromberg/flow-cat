import { ManagerSoon } from '../manager-soon';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export default function Page() {
  return <ManagerSoon tab="schedule" comes="The new schedule comes in release 2, with one-day shifts and clean-up." links={[['/admin/shifts', 'Open the current schedule']]} />;
}
