import { getGateway } from '../../../lib/sheets';
import { setSessionCookie } from '../../../lib/session';
import { authenticateWorker, setWorkerLang } from '@scourage/worklog-core';
import { isLang } from '../../../lib/i18n/lang-cookie';
import { setLangCookie } from '../../../lib/request-lang';

export const runtime = 'nodejs';

export async function POST(req: Request) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: 'bad request' }, { status: 400 });
  }
  const { phone, teudatZeut, lang } = (body ?? {}) as { phone?: unknown; teudatZeut?: unknown; lang?: unknown };
  if (typeof phone !== 'string' || typeof teudatZeut !== 'string') {
    return Response.json({ error: 'bad request' }, { status: 400 });
  }
  try {
    const worker = await authenticateWorker(getGateway(), phone, teudatZeut);
    if (!worker) {
      return Response.json({ error: "Phone number or teudat zeut didn't match." }, { status: 401 });
    }
    await setSessionCookie(worker.phone);
    await keepLoginLang(worker.phone, worker.lang, lang);
    return Response.json({ ok: true });
  } catch (err) {
    console.error('login failed (sheets):', err);
    return Response.json({ error: 'Service unavailable, try again.' }, { status: 503 });
  }
}

/**
 * A worker with no saved language keeps the one they picked on the login page; a saved one is left alone.
 * Never fails the login: the language is a nicety.
 */
async function keepLoginLang(phone: string, saved: string | undefined, picked: unknown): Promise<void> {
  try {
    if (!saved && isLang(picked)) {
      await setWorkerLang(getGateway(), phone, picked);
      await setLangCookie(picked); // first screens show it even if a server's read cache is behind
    } else {
      await setLangCookie(null); // don't carry someone else's just-switched language into this account
    }
  } catch (err) {
    console.error('saving the login language failed:', err);
  }
}
