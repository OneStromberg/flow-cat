import type { SheetsGateway } from '@scourage/sheets-helper';
import {
  listWorkers, listInstances, listAssignments, listCalls, listLeave, isOnLeave, instancesOverlap, loadReadiness,
  normalizePhone, todayISO, CALL_REASON_LABEL, type Worker,
} from '@scourage/worklog-core';
import { loadCallerContext } from '../caller-context';
import { loadHoursData } from '../data/worker-hours';
import { addDaysISO } from '../data/worker-checkin';
import { proposeAction, AGENT_KINDS } from './actions';

/**
 * Tools the Hermes agent gets over MCP. Reads are free; the only write is propose_action, which a manager
 * approves with a tap. Never return ID numbers (teudat zeut), passwords or invite codes.
 */
type Args = Record<string, unknown>;
interface Tool {
  name: string;
  description: string;
  inputSchema: { type: 'object'; properties: Record<string, unknown>; required?: string[] };
  run: (gw: SheetsGateway, a: Args, tz: string) => Promise<unknown>;
}

const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
const DATE = { type: 'string', description: 'YYYY-MM-DD (company time, Israel)' };
const isDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s);

const brief = (w: Worker) => ({
  name: w.name, phone: w.phone, active: w.active, role: w.role || (w.admin ? 'admin' : 'worker'), places: w.places,
  city: w.city ?? '', work_cities: w.workCities ?? [], hebrew: w.hebrewLevel ?? '', transport: w.transportation ?? '',
  app_last_seen: w.lastSeen ?? '', onboarding: w.onboarding || 'done', telegram_linked: !!w.telegramChatId,
});

function findWorkers(ws: Worker[], q: string): Worker[] {
  const p = normalizePhone(q);
  if (p && /\d{6}/.test(q)) return ws.filter((w) => w.phone === p);
  const s = q.toLowerCase();
  return ws.filter((w) => w.name.toLowerCase().includes(s));
}

export const TOOLS: Tool[] = [
  {
    name: 'get_readiness',
    description: 'Who is ready for a date: per shift, each assigned worker is confirmed / declined / app (has the app, not answered) / noapp. Default: tomorrow.',
    inputSchema: { type: 'object', properties: { date: DATE } },
    run: (gw, a, tz) => loadReadiness(gw, isDate(str(a.date)) ? str(a.date) : addDaysISO(todayISO(tz), 1)),
  },
  {
    name: 'list_shifts',
    description: 'Shifts between two dates (max 31 days) with assigned workers and their confirmation. Includes instance_id for propose_action.',
    inputSchema: { type: 'object', properties: { from: DATE, to: DATE }, required: ['from', 'to'] },
    run: async (gw, a) => {
      const from = str(a.from), to = str(a.to);
      if (!isDate(from) || !isDate(to) || to < from || addDaysISO(from, 31) < to) throw new Error('from/to must be YYYY-MM-DD, at most 31 days apart');
      const [inst, asg, ws] = await Promise.all([listInstances(gw, { from, to }), listAssignments(gw), listWorkers(gw)]);
      const name = new Map(ws.map((w) => [w.phone, w.name]));
      return inst.filter((i) => i.status !== 'cancelled').sort((x, y) => (x.date + x.start).localeCompare(y.date + y.start)).map((i) => ({
        instance_id: i.id, date: i.date, start: i.start, end: i.end, place: i.location, headcount: i.headcount,
        people: asg.filter((x) => x.instanceId === i.id).map((x) => ({ name: name.get(x.employeePhone) || x.employeePhone, phone: x.employeePhone, confirmed: x.confirmed || '' })),
      }));
    },
  },
  {
    name: 'get_worker',
    description: 'One worker by phone or (part of) name: profile, current/next/past shifts, places, hours this cycle and total, recent calls. Several matches → list to choose from.',
    inputSchema: { type: 'object', properties: { query: { type: 'string' } }, required: ['query'] },
    run: async (gw, a, tz) => {
      const found = findWorkers(await listWorkers(gw), str(a.query));
      if (found.length !== 1) return { matches: found.slice(0, 20).map(brief) };
      const w = found[0];
      const [ctx, hours] = await Promise.all([loadCallerContext(gw, w.phone, tz), loadHoursData(gw, w)]);
      return { ...brief(w), ...ctx, hours_current_cycle: +hours.openHours.toFixed(2), hours_total: +(hours.openHours + hours.lockedHours).toFixed(2) };
    },
  },
  {
    name: 'list_workers',
    description: 'All workers (active only unless all=true): name, phone, places, city, app usage, onboarding step.',
    inputSchema: { type: 'object', properties: { all: { type: 'boolean' } } },
    run: async (gw, a) => (await listWorkers(gw)).filter((w) => a.all === true || w.active).map(brief),
  },
  {
    name: 'free_workers',
    description: 'Who could take a shift: active, not already on an overlapping shift, not on approved leave. Those who list the shift\'s place come first.',
    inputSchema: { type: 'object', properties: { instance_id: { type: 'string' } }, required: ['instance_id'] },
    run: async (gw, a) => {
      const inst = await listInstances(gw, { from: '0000-01-01', to: '9999-12-31' });
      const shift = inst.find((i) => i.id === str(a.instance_id));
      if (!shift) throw new Error('shift not found');
      const [asg, ws, leave] = await Promise.all([listAssignments(gw), listWorkers(gw), listLeave(gw, { status: 'approved', from: shift.date, to: shift.date })]);
      const byId = new Map(inst.map((i) => [i.id, i]));
      const busy = new Set(asg.filter((x) => { const o = byId.get(x.instanceId); return o && o.status !== 'cancelled' && (o.id === shift.id || instancesOverlap(o, shift)); }).map((x) => x.employeePhone));
      const free = ws.filter((w) => w.active && !w.admin && !busy.has(w.phone) && !isOnLeave(leave, w.phone, shift.date));
      return free.map((w) => ({ ...brief(w), knows_place: w.places.includes(shift.location) })).sort((x, y) => Number(y.knows_place) - Number(x.knows_place));
    },
  },
  {
    name: 'recent_calls',
    description: 'Latest calls to the phone secretary (newest first): caller, matched worker, reason, urgency, summary.',
    inputSchema: { type: 'object', properties: { limit: { type: 'number', description: 'default 10, max 50' } } },
    run: async (gw, a) => {
      const n = Math.min(50, Math.max(1, Number(a.limit) || 10));
      return (await listCalls(gw)).filter((c) => !c.isSpam).slice(0, n).map((c) => ({
        at: c.startedAt || c.createdAt, caller: c.callerName, phone: c.callbackNumber || c.callerId, worker_phone: c.workerPhone,
        reason: CALL_REASON_LABEL[c.reason], urgency: c.urgency, summary: c.summary,
      }));
    },
  },
  {
    name: 'propose_action',
    description: 'Propose a change; it is posted to the managers\' group with ✅/❌ and runs only if a manager taps ✅. Kinds: invite_to_app (phone), remind_confirm (phone + instance_id: push/Telegram "confirm you are coming tomorrow"), assign_shift (phone + instance_id). Always give a short Russian reason.',
    inputSchema: {
      type: 'object',
      properties: { kind: { type: 'string', enum: [...AGENT_KINDS] }, phone: { type: 'string' }, instance_id: { type: 'string' }, reason: { type: 'string' } },
      required: ['kind', 'phone', 'reason'],
    },
    run: async (gw, a) => {
      const r = await proposeAction(gw, { kind: str(a.kind), phone: str(a.phone), instanceId: str(a.instance_id) || undefined, reason: str(a.reason) });
      if (!r.ok) throw new Error(r.error);
      return { posted: true, id: r.id, note: 'Posted to the group; waiting for a manager to tap.' };
    },
  },
];

/** MCP JSON-RPC (stateless, JSON responses). Returns null for notifications (no reply). */
export async function handleMcp(gw: SheetsGateway, msg: { id?: unknown; method?: string; params?: Record<string, unknown> }, tz: string) {
  const reply = (result: unknown) => ({ jsonrpc: '2.0', id: msg.id ?? null, result });
  const fail = (code: number, message: string) => ({ jsonrpc: '2.0', id: msg.id ?? null, error: { code, message } });
  if (msg.id === undefined) return null;
  switch (msg.method) {
    case 'initialize':
      return reply({
        protocolVersion: typeof msg.params?.protocolVersion === 'string' ? msg.params.protocolVersion : '2025-03-26',
        capabilities: { tools: {} },
        serverInfo: { name: 'flowcat', version: '1.0.0' },
        instructions: 'FlowCat security-guard staffing data (Israel). Read freely; change things only via propose_action.',
      });
    case 'ping':
      return reply({});
    case 'tools/list':
      return reply({ tools: TOOLS.map(({ name, description, inputSchema }) => ({ name, description, inputSchema })) });
    case 'tools/call': {
      const tool = TOOLS.find((t) => t.name === msg.params?.name);
      if (!tool) return fail(-32602, `unknown tool ${String(msg.params?.name)}`);
      try {
        const out = await tool.run(gw, (msg.params?.arguments ?? {}) as Args, tz);
        return reply({ content: [{ type: 'text', text: JSON.stringify(out) }] });
      } catch (e) {
        return reply({ content: [{ type: 'text', text: (e as Error).message }], isError: true });
      }
    }
    default:
      return fail(-32601, `method not found: ${msg.method}`);
  }
}
