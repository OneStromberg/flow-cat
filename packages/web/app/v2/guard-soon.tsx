import { redirect } from 'next/navigation';
import { isManager, requireV2Worker } from '../../lib/v2/gate';
import { g } from '../../lib/v2/strings';
import { t } from '../../lib/i18n/strings';
import { needsName } from '../../lib/full-name';
import { requestLang } from '../../lib/request-lang';
import { LangSwitcher } from '../app/lang-switcher';
import { GuardTabs } from './shift/guard-tabs';
import { Cat, LogOut } from './ui';

/** A guard's tab that is not redesigned yet: stays in /v2 and offers the current page in a new tab. */
export async function GuardSoon({ tab, href }: { tab: 'days' | 'me'; href: string }) {
  const worker = await requireV2Worker();
  if (needsName(worker.name)) redirect('/onboarding');
  const lang = await requestLang(worker);
  return (
    <div className="guard" dir={lang === 'he' ? 'rtl' : 'ltr'} lang={lang}>
      <main className="page">
        <h1>{tab === 'me' ? <bdi>{worker.name}</bdi> : g('days', lang)}</h1>
        {tab === 'me' && <div className="card"><LangSwitcher lang={lang} /></div>}
        <div className="card soon">
          <Cat mood="rest" fill="var(--brand)" eye="#fff" />
          <h2>{g('soon', lang)}</h2>
          <p>{g('soonHow', lang)}</p>
          <a className="btn pri" href={href} target="_blank" rel="noreferrer">{g('openCurrent', lang)}</a>
        </div>
        {tab === 'me' && <LogOut label={t('common.logout', lang)} />}
      </main>
      <div className="foot"><GuardTabs lang={lang} manager={isManager(worker)} tab={tab} /></div>
    </div>
  );
}
