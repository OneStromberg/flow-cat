export function normalizePhone(s: string): string {
  let digits = (s ?? '').replace(/\D+/g, '');
  if (digits.startsWith('00')) digits = digits.slice(2);
  if (digits.startsWith('0')) digits = '972' + digits.slice(1); // Israeli local → international
  if (digits.startsWith('9720')) digits = '972' + digits.slice(4); // "+972 0…": kept the local 0 after the code
  if (/^[57]\d{8}$/.test(digits)) digits = '972' + digits; // Israeli mobile typed without the 0
  return digits;
}

export function toE164(phone: string): string {
  const digits = (phone ?? '').replace(/\D/g, '');
  return digits ? `+${digits}` : '';
}
