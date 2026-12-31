import { getGateway, COMPANY_TZ } from '../../../../../lib/sheets';
import { requireManagerOrAdmin } from '../../../../../lib/session';
import {
  updateTemplate,
  applyTemplateEdit,
  applyTemplatePremium,
  generateInstances,
  validateShiftPremium,
  isNightSetting,
  todayISO,
  type AddTemplateInput,
} from '@scourage/worklog-core';

export const runtime = 'nodejs';

export async function POST(req: Request, context: { params: Promise<{ id: string }> }) {
  const admin = await requireManagerOrAdmin();
  if (!admin) return Response.json({ error: 'unauthorized' }, { status: 401 });

  const { id } = await context.params;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: 'bad json' }, { status: 400 });
  }
  const b = (body ?? {}) as Record<string, unknown>;
  const str = (v: unknown) => (typeof v === 'string' ? v : '');
  const input: AddTemplateInput = {
    location: str(b.location),
    label: str(b.label),
    days: Array.isArray(b.days)
      ? (b.days as unknown[]).filter((x) => typeof x === 'string') as string[]
      : [],
    start: str(b.start),
    end: str(b.end),
    headcount: str(b.headcount),
    validFrom: str(b.validFrom),
    validTo: str(b.validTo),
    rate: str(b.rate),
    instructions: str(b.instructions),
    dayTimes: Array.isArray(b.dayTimes)
      ? (b.dayTimes as any[]).map((d) => ({ day: str(d?.day), start: str(d?.start), end: str(d?.end) })).filter((d) => d.day)
      : undefined,
    selfieStart: Boolean(b.selfieStart),
    selfieEnd: Boolean(b.selfieEnd),
  };
  // The Shabbat/holiday default of the template's shifts changes what is paid: admins only. A manager's form does
  // not carry it and the stored value stays.
  if ('premium' in b) {
    if (admin.role !== 'admin') return Response.json({ error: 'Only an admin can change Shabbat and holiday hours' }, { status: 403 });
    const checked = validateShiftPremium(b.premium);
    if (!checked.ok) return Response.json({ errors: { premium: checked.error } }, { status: 400 });
    input.premium = checked.value;
  }
  if ('night' in b) {
    if (admin.role !== 'admin') return Response.json({ error: 'Only an admin can change night shift hours' }, { status: 403 });
    if (typeof b.night !== 'string' || !isNightSetting(b.night)) return Response.json({ errors: { night: 'Choose how these shifts count night hours' } }, { status: 400 });
    input.night = b.night;
  }

  try {
    const gw = getGateway();
    const r = await updateTemplate(gw, id, input);
    if (!r.ok) return Response.json({ errors: r.errors }, { status: 400 });
    const today = new Date().toISOString().slice(0, 10);
    let seedWarning = false;
    try {
      await applyTemplateEdit(gw, id, today);
      await generateInstances(gw, today);
    } catch (e) {
      seedWarning = true;
      console.error('[shifts/[id]] propagate/seed after save failed:', e);
    }
    // "Apply to all future shifts": write the template's value to the shifts already made, from today on.
    let premiumApplied: number | undefined;
    if (b.applyPremium === true && input.premium !== undefined) {
      const applied = await applyTemplatePremium(gw, id, todayISO(COMPANY_TZ));
      if (applied.ok) premiumApplied = applied.updated;
    }
    let nightApplied: number | undefined;
    if (b.applyNight === true && input.night !== undefined) {
      const applied = await applyTemplatePremium(gw, id, todayISO(COMPANY_TZ), 'night');
      if (applied.ok) nightApplied = applied.updated;
    }
    return Response.json({ ok: true, seedWarning, premiumApplied, nightApplied });
  } catch (err) {
    console.error('update template failed:', err);
    return Response.json({ error: 'save failed' }, { status: 503 });
  }
}
