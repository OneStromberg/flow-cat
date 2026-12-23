import { GuardSoon } from '../guard-soon';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export default function Page() {
  return <GuardSoon tab="me" href="/app/profile" />;
}
