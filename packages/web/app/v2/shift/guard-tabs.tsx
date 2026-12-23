import Link from 'next/link';
import type { Lang } from '../../../lib/i18n/strings';
import { g } from '../../../lib/v2/strings';
import { Icon } from '../ui';

/** My days and Me are not redesigned yet: they open the current screens. */
export function GuardTabs({ lang, manager }: { lang: Lang; manager: boolean }) {
  return (
    <nav className="tabs">
      <Link href="/v2/shift" aria-current="page"><span><Icon name="clock" /></span>{g('shift', lang)}</Link>
      <Link href="/app/hours"><span><Icon name="cal" /></span>{g('days', lang)}</Link>
      <Link href="/app/profile"><span><Icon name="user" /></span>{g('me', lang)}</Link>
      {manager && <Link href="/v2/today"><span><Icon name="today" /></span>{g('manager', lang)}</Link>}
    </nav>
  );
}
