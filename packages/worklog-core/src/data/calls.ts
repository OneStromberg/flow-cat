import { objectToRow, rowsToObjects, type SheetsGateway } from '@scourage/sheets-helper';
import { normalizePhone } from './phone.ts';

/** Calls answered by the Vapi AI secretary (end-of-call-report webhook). */
export const CALL_REASONS = ['running_late', 'cant_reach_location', 'day_off_request', 'new_caller', 'other', 'spam'] as const;
export type CallReason = (typeof CALL_REASONS)[number];

const URGENCY: Record<CallReason, 'high' | 'normal' | 'low'> = {
  running_late: 'high',
  cant_reach_location: 'high',
  day_off_request: 'normal',
  new_caller: 'normal',
  other: 'normal',
  spam: 'low',
};

export const CALL_REASON_LABEL: Record<CallReason, string> = {
  running_late: 'Опаздывает',
  cant_reach_location: 'Не может добраться',
  day_off_request: 'Выходной',
  new_caller: 'Новый',
  other: 'Сообщение',
  spam: 'Спам',
};

export interface Call {
  id: string;
  createdAt: string;
  startedAt: string;
  endedAt: string;
  endedReason: string;
  callerId: string; // number the carrier passed through ('' if hidden)
  callerName: string;
  callbackNumber: string;
  currentLocation: string;
  reason: CallReason;
  language: 'he' | 'ru' | 'other';
  urgency: 'high' | 'normal' | 'low';
  reasonDetails: Record<string, unknown>;
  summary: string;
  isSpam: boolean;
  workerPhone: string; // matched FlowCat worker, '' if unknown caller
  transcript: string;
  recordingUrl: string;
}

const CALL_COLUMNS = [
  'id', 'created_at', 'started_at', 'ended_at', 'ended_reason', 'caller_id', 'caller_name', 'callback_number',
  'current_location', 'call_reason', 'language', 'urgency', 'reason_details', 'summary', 'is_spam', 'worker_phone',
  'transcript', 'recording_url',
];
const TAB = 'Calls';
const MAX_TRANSCRIPT = 40_000; // Sheets cell limit is 50k chars

const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');

/** LLM gives digits in any shape ("972585…", "058-…"): make it dialable, +972… or local 0…. */
export function cleanPhone(v: unknown): string {
  const d = str(v).replace(/[^\d+]/g, '');
  if (!d || d.startsWith('+')) return d;
  return d.startsWith('972') ? '+' + d : d;
}

/** Vapi `end-of-call-report` message → Call. Structured Outputs first, legacy analysisPlan as fallback. */
export function callFromVapiReport(m: any, now: Date = new Date()): Call {
  const outs: any[] = Object.values(m?.artifact?.structuredOutputs ?? {});
  const sd = (outs.find((o) => o?.name === 'call_record') ?? outs[0])?.result ?? m?.analysis?.structuredData ?? {};
  const reason: CallReason = CALL_REASONS.includes(sd.call_reason) ? sd.call_reason : 'other';
  // Timed out on silence before giving a name = nobody / a robot on the line.
  const silent = m?.endedReason === 'silence-timed-out' && !str(sd.caller_name);
  const isSpam = sd.is_spam === true || reason === 'spam' || silent;
  const finalReason: CallReason = isSpam ? 'spam' : reason;
  const details = sd.reason_details;
  return {
    id: str(String(m?.call?.id ?? m?.id ?? '')).replace(/[^\w-]/g, ''),
    createdAt: now.toISOString(),
    startedAt: str(m?.startedAt ?? m?.call?.startedAt),
    endedAt: str(m?.endedAt ?? m?.call?.endedAt),
    endedReason: str(m?.endedReason),
    callerId: cleanPhone(m?.customer?.number ?? m?.call?.customer?.number),
    callerName: str(sd.caller_name),
    callbackNumber: cleanPhone(sd.callback_number),
    currentLocation: str(sd.current_location),
    reason: finalReason,
    language: sd.language === 'he' || sd.language === 'ru' ? sd.language : 'other',
    urgency: URGENCY[finalReason], // derived, not trusted from the LLM
    reasonDetails: details && typeof details === 'object' && !Array.isArray(details) ? details : details ? { message: String(details) } : {},
    summary: str(sd.summary ?? m?.analysis?.summary),
    isSpam,
    workerPhone: '',
    transcript: String(m?.artifact?.transcript ?? m?.transcript ?? '').slice(0, MAX_TRANSCRIPT),
    recordingUrl: str(m?.artifact?.recordingUrl ?? m?.recordingUrl),
  };
}

/** Worker whose phone matches the caller ID (or, failing that, the dictated callback number). */
export function matchWorkerPhone(call: Call, workerPhones: string[]): string {
  const known = new Set(workerPhones.map(normalizePhone).filter(Boolean));
  for (const p of [call.callerId, call.callbackNumber]) {
    const n = normalizePhone(p);
    if (n && known.has(n)) return n;
  }
  return '';
}

/** Saves the call once. Returns false when this call id was already stored (Vapi retries). */
export async function saveCall(gateway: SheetsGateway, call: Call): Promise<boolean> {
  if (!call.id) throw new Error('call id required');
  if (!(await gateway.tryClaim(`vapi-call|${call.id}`, Infinity))) return false;
  const record: Record<string, string> = {
    id: call.id,
    created_at: call.createdAt,
    started_at: call.startedAt,
    ended_at: call.endedAt,
    ended_reason: call.endedReason,
    caller_id: call.callerId,
    caller_name: call.callerName,
    callback_number: call.callbackNumber,
    current_location: call.currentLocation,
    call_reason: call.reason,
    language: call.language,
    urgency: call.urgency,
    reason_details: JSON.stringify(call.reasonDetails),
    summary: call.summary,
    is_spam: call.isSpam ? 'true' : 'false',
    worker_phone: call.workerPhone,
    transcript: call.transcript,
    recording_url: call.recordingUrl,
  };
  const rows = await gateway.readTab(TAB);
  const existing = rows[0] && rows[0].length ? rows[0].map((h) => h.trim()) : [];
  const header = [...existing];
  for (const c of CALL_COLUMNS) if (!header.includes(c)) header.push(c);
  if (existing.length === 0 || header.length !== existing.length) await gateway.writeHeaderRow(TAB, header);
  await gateway.appendRow(TAB, objectToRow(record, header));
  return true;
}

/** Newest first. */
export async function listCalls(gateway: SheetsGateway): Promise<Call[]> {
  return rowsToObjects(await gateway.readTab(TAB))
    .filter((o) => (o.id ?? '').trim() !== '')
    .map((o) => {
      let reasonDetails: Record<string, unknown> = {};
      try { reasonDetails = JSON.parse(o.reason_details || '{}'); } catch { /* keep {} */ }
      const reason = (CALL_REASONS as readonly string[]).includes(o.call_reason) ? (o.call_reason as CallReason) : 'other';
      return {
        id: o.id.trim(),
        createdAt: o.created_at ?? '',
        startedAt: o.started_at ?? '',
        endedAt: o.ended_at ?? '',
        endedReason: o.ended_reason ?? '',
        callerId: o.caller_id ?? '',
        callerName: o.caller_name ?? '',
        callbackNumber: o.callback_number ?? '',
        currentLocation: o.current_location ?? '',
        reason,
        language: (o.language === 'he' || o.language === 'ru' ? o.language : 'other') as Call['language'],
        urgency: URGENCY[reason],
        reasonDetails,
        summary: o.summary ?? '',
        isSpam: o.is_spam === 'true',
        workerPhone: o.worker_phone ?? '',
        transcript: o.transcript ?? '',
        recordingUrl: o.recording_url ?? '',
      };
    })
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/** Telegram/push text: "[Reason] Name — Location", summary, the number the call came from, callback if different. */
export function formatCallCard(call: Call, workerName = ''): string {
  const who = workerName || call.callerName || call.callbackNumber || call.callerId || '?';
  const lines = [`[${CALL_REASON_LABEL[call.reason]}] ${who} — ${call.currentLocation || '?'}`];
  if (call.summary) lines.push(call.summary);
  lines.push(`📞 Звонил с: ${call.callerId || 'номер скрыт'}`);
  if (call.callbackNumber && normalizePhone(call.callbackNumber) !== normalizePhone(call.callerId)) {
    lines.push(`↩️ Перезвонить: ${call.callbackNumber}`);
  }
  return lines.join('\n');
}
