/** libsignal (inside Baileys) console-logs whole session records, private keys included; keep only the label. */
export function quietSessionLogs(c: Pick<Console, 'log' | 'info' | 'warn' | 'error'>): void {
  for (const k of ['log', 'info', 'warn', 'error'] as const) {
    const orig = c[k].bind(c);
    c[k] = (...a: unknown[]) => (typeof a[0] === 'string' && /session/i.test(a[0]) ? orig(a[0]) : orig(...a));
  }
}
