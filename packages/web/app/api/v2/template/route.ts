import { listRecurring, listTemplates, listWorkers, normalizePhone, sortTemplatesForDisplay, todayISO, unassignFromTemplate } from '@scourage/worklog-core';
import { POST as create } from '../../admin/shifts/route';
import { POST as update } from '../../admin/shifts/[id]/route';
import { DELETE as remove } from '../../admin/shifts/templates/[id]/route';
import { POST as assign } from '../../admin/shift-assignments/route';
import { getGateway, getRequestGateway, COMPANY_TZ } from '../../../../lib/sheets';
import { managerRoute, str } from '../../../../lib/v2/api';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Active weekly templates with their regular guards. */
export const GET = managerRoute(async () => {
  const gw = getRequestGateway();
  const [templates, regular, workers] = await Promise.all([listTemplates(gw), listRecurring(gw), listWorkers(gw)]);
  const name = new Map(workers.filter((w) => w.active).map((w) => [w.phone, w.name || w.phone]));
  return {
    templates: sortTemplatesForDisplay(templates.filter((t) => t.active)).map((t) => ({
      ...t, guards: regular.filter((r) => r.active && r.templateId === t.id && name.has(normalizePhone(r.employeePhone))).map((r) => ({ phone: r.employeePhone, name: name.get(normalizePhone(r.employeePhone))! })),
    })),
  };
});

/** Saving goes through the current app's own handlers, so their rules (and what they do to coming shifts) stay in one place. */
export const POST = managerRoute(async (b, _me, req) => {
  const action = str(b.action), id = str(b.id), phone = str(b.phone);
  const pass = (body: unknown) => new Request(req.url, { method: 'POST', headers: req.headers, body: JSON.stringify(body) });
  const params = { params: Promise.resolve({ id }) };
  if (action === 'delete') return remove(pass({}), params);
  if (action === 'addGuard') return assign(pass({ action: 'addRecurring', templateId: id, phone }));
  if (action === 'removeGuard') return unassignFromTemplate(getGateway(), id, phone, todayISO(COMPANY_TZ));
  return id ? update(pass(b), params) : create(pass(b));
});
