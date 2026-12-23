import { ManagerSoon } from '../manager-soon';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export default function Page() {
  return <ManagerSoon tab="hours" comes="Records come in release 2; approval and reports in release 3." links={[['/admin/attendance', 'Open current attendance'], ['/admin/payroll', 'Open current payroll']]} />;
}
