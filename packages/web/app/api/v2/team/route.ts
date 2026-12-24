import { archiveWorker, normalizePhone, restoreWorker, setPlaceContact } from '@scourage/worklog-core';
import { getGateway, getRequestGateway, COMPANY_TZ } from '../../../../lib/sheets';
import { fail, managerRoute, str } from '../../../../lib/v2/api';
import { loadPerson, loadTeam } from '../../../../lib/v2/team';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = managerRoute(async (b) => {
  if (!str(b.phone)) return loadTeam(getRequestGateway(), COMPANY_TZ);
  return (await loadPerson(getRequestGateway(), str(b.phone), COMPANY_TZ)) ?? fail('This person is not on the list any more', 404);
});

export const POST = managerRoute(async (b, me) => {
  const gw = getGateway(), action = str(b.action);
  if (action === 'contact') {
    const phone = str(b.phone);
    if (phone && !/^\+?[\d\s\-()]{9,17}$/.test(phone)) return fail('Check the phone number');
    const r = await setPlaceContact(gw, str(b.site), { name: str(b.name).slice(0, 80), phone });
    return r.ok ? {} : fail('This site is not on the list any more', 404);
  }
  if (action !== 'archive' && action !== 'restore') return fail('Unknown action');
  if (me.role !== 'admin') return fail('Only an admin can do this', 403);
  const phone = normalizePhone(str(b.phone));
  if (action === 'restore') return (await restoreWorker(gw, phone)) ? {} : fail('This person is not on the list any more', 404);
  if (phone === me.phone) return fail('You can’t archive yourself');
  const r = await archiveWorker(gw, phone, COMPANY_TZ);
  if (!r.ok) return r.error === 'on shift' ? fail('They are on a shift now. Try again after they check out.', 409) : fail('This person is not on the list any more', 404);
  return { deleted: r.deleted, freed: r.freed };
});
