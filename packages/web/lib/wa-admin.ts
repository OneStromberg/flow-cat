/** Admin → WhatsApp page requests: add a number to listen to, remove it, or flip it from a worker's card. */
export type WaAdminAction =
  | { action: 'add'; phone: string; name: string; role: 'worker' | 'manager' }
  | { action: 'remove'; phone: string }
  | { action: 'toggle'; phone: string; on: boolean };

export function parseWaAdminBody(b: unknown): WaAdminAction | { error: string } {
  const o = (b ?? {}) as Record<string, unknown>;
  const phone = typeof o.phone === 'string' ? o.phone.trim() : '';
  if (!phone) return { error: 'phone required' };
  if (o.action === 'add') {
    const role = o.role === undefined || o.role === '' ? 'worker' : o.role;
    if (role !== 'worker' && role !== 'manager') return { error: 'bad role' };
    return { action: 'add', phone, name: typeof o.name === 'string' ? o.name.trim() : '', role };
  }
  if (o.action === 'remove') return { action: 'remove', phone };
  if (o.action === 'toggle' && typeof o.on === 'boolean') return { action: 'toggle', phone, on: o.on };
  return { error: 'bad action' };
}
