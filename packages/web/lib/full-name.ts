const word = (s: string) => /\p{L}/u.test(s);

/** A worker must have a first name and a surname (two words with letters) before using the app. */
export function needsName(name: string | undefined): boolean {
  return (name ?? '').trim().split(/\s+/).filter(word).length < 2;
}

/** Splits a stored "First Last" name: the first word is the first name, everything after it the last name. */
export function splitFullName(name: unknown): { first: string; last: string } {
  const words = (typeof name === 'string' ? name : '').trim().split(/\s+/).filter(Boolean);
  return { first: words[0] ?? '', last: words.slice(1).join(' ') };
}

/** Which of the two name fields is unusable (empty or without letters). Empty object = both fine. */
export function nameErrors(first: unknown, last: unknown): { firstName?: string; lastName?: string } {
  const errors: { firstName?: string; lastName?: string } = {};
  if (!word(typeof first === 'string' ? first : '')) errors.firstName = 'Required';
  if (!word(typeof last === 'string' ? last : '')) errors.lastName = 'Required';
  return errors;
}

/** "First Last" from the two form fields, or null when either is missing. */
export function fullName(first: unknown, last: unknown): string | null {
  const f = typeof first === 'string' ? first.trim().replace(/\s+/g, ' ') : '';
  const l = typeof last === 'string' ? last.trim().replace(/\s+/g, ' ') : '';
  if (!word(f) || !word(l)) return null;
  return `${f} ${l}`.slice(0, 80);
}
