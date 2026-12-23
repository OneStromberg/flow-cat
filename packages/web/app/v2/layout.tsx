import type { Metadata } from 'next';
import './v2.css';
import { requireV2Worker } from '../../lib/v2/gate';
import { requestLang } from '../../lib/request-lang';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'FlowCat v2', robots: { index: false, follow: false } };

export default async function V2Layout({ children }: { children: React.ReactNode }) {
  const lang = await requestLang(await requireV2Worker());
  return <div className="v2" data-lang={lang}>{children}</div>;
}
