import Link from 'next/link';
import type { Lang } from '../../../lib/i18n/strings';
import { g } from '../../../lib/v2/strings';
import { Icon } from '../ui';

export function GuardTabs({ lang, manager, tab = 'shift' }: { lang: Lang; manager: boolean; tab?: 'shift' | 'days' | 'me' }) {
  const at = (id: string) => (id === tab ? 'page' as const : undefined);
  return (
    <nav className="tabs">
      <Link href="/v2/shift" aria-current={at('shift')}><span><Icon name="clock" /></span>{g('shift', lang)}</Link>
      <Link href="/v2/days" aria-current={at('days')}><span><Icon name="cal" /></span>{g('days', lang)}</Link>
      <Link href="/v2/me" aria-current={at('me')}><span><Icon name="user" /></span>{g('me', lang)}</Link>
      {manager && <Link href="/v2/today"><span><Icon name="today" /></span>{g('manager', lang)}</Link>}
    </nav>
  );
}
