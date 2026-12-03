/** Admin → WhatsApp page requests: add a number to listen to, remove it, or flip it from a worker's card. */
export type WaAdminAction =
  | { action: 'add'; phone: string; name: string; role: 'worker' | 'manager'; note: string }
  | { action: 'note'; phone: string; note: string }
  | { action: 'remove'; phone: string }
  | { action: 'toggle'; phone: string; on: boolean }
  | { action: 'group_add'; jid: string; name: string; note: string }
  | { action: 'group_note'; jid: string; note: string }
  | { action: 'group_remove'; jid: string }
  | { action: 'send'; on: boolean };

export function parseWaAdminBody(b: unknown): WaAdminAction | { error: string } {
  const o = (b ?? {}) as Record<string, unknown>;
  if (typeof o.action === 'string' && o.action.startsWith('group_')) return parseGroupAction(o);
  // Roma's switch: may Hermes's approved messages go out from his WhatsApp.
  if (o.action === 'send') return typeof o.on === 'boolean' ? { action: 'send', on: o.on } : { error: 'on must be true/false' };
  const phone = typeof o.phone === 'string' ? o.phone.trim() : '';
  if (!phone) return { error: 'phone required' };
  // Roma's free text: what exactly we expect from this person on WhatsApp (Hermes reads it with every batch).
  const note = typeof o.note === 'string' ? o.note.trim().slice(0, 1000) : '';
  if (o.action === 'add') {
    const role = o.role === undefined || o.role === '' ? 'worker' : o.role;
    if (role !== 'worker' && role !== 'manager') return { error: 'bad role' };
    if (!note) return { error: 'note required' };
    return { action: 'add', phone, name: typeof o.name === 'string' ? o.name.trim() : '', role, note };
  }
  if (o.action === 'note') return note ? { action: 'note', phone, note } : { error: 'note required' };
  if (o.action === 'remove') return { action: 'remove', phone };
  if (o.action === 'toggle' && typeof o.on === 'boolean') return { action: 'toggle', phone, on: o.on };
  return { error: 'bad action' };
}

function parseGroupAction(o: Record<string, unknown>): WaAdminAction | { error: string } {
  const jid = typeof o.jid === 'string' ? o.jid.trim() : '';
  if (!/^[\d-]+@g\.us$/.test(jid)) return { error: 'group id required' };
  const note = typeof o.note === 'string' ? o.note.trim().slice(0, 1000) : '';
  if (o.action === 'group_remove') return { action: 'group_remove', jid };
  if (!note) return { error: 'note required' };
  if (o.action === 'group_note') return { action: 'group_note', jid, note };
  if (o.action === 'group_add') return { action: 'group_add', jid, name: typeof o.name === 'string' ? o.name.trim() : '', note };
  return { error: 'bad action' };
}

/** Why a WhatsApp admin form can't be saved yet ('' = ready). Buttons never sit silently disabled. */
export function waFormProblem(f: { phone?: string; group?: string; note: string; needName?: boolean; name?: string }): string {
  if (f.group !== undefined) {
    if (!f.group) return 'Выберите группу';
    return f.note.trim() ? '' : 'Напишите, что мы ждём от этой группы';
  }
  if (!f.phone?.trim()) return 'Впишите номер телефона';
  if (f.needName && !f.name?.trim()) return 'Впишите имя';
  return f.note.trim() ? '' : 'Напишите, что мы ждём от этого человека';
}
