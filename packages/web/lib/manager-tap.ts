/**
 * Manager-only buttons (day-off, invite, remind): pressed inside the managers' group (its membership is the
 * access list), or by someone whose linked FlowCat account is a manager/admin.
 */
export function isManagerTap(
  cq: { message?: { chat?: { id?: number | string } } },
  worker: { admin?: boolean; role?: string } | null | undefined,
  group = process.env.TELEGRAM_CALLS_CHAT_ID?.trim() ?? '',
): boolean {
  if (group && String(cq.message?.chat?.id ?? '') === group) return true;
  return !!(worker?.admin || worker?.role === 'manager' || worker?.role === 'admin');
}
