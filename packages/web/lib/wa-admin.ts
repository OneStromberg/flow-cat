/** Admin → WhatsApp page requests: add a number to listen to, remove it, or flip it from a worker's card. */
export type WaAdminAction =
  | { action: 'add'; phone: string; name: string; role: 'worker' | 'manager'; note: string }
  | { action: 'note'; phone: string; note: string }
  | { action: 'remove'; phone: string }
  | { action: 'toggle'; phone: string; on: boolean };

export function parseWaAdminBody(b: unknown): WaAdminAction | { error: string } {
  const o = (b ?? {}) as Record<string, unknown>;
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
