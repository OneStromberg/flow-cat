const word = (s: string) => /\p{L}/u.test(s);

/** A worker must have a first name and a surname (two words with letters) before using the app. */
export function needsName(name: string | undefined): boolean {
  return (name ?? '').trim().split(/\s+/).filter(word).length < 2;
}

/** "First Last" from the two form fields, or null when either is missing. */
export function fullName(first: unknown, last: unknown): string | null {
  const f = typeof first === 'string' ? first.trim().replace(/\s+/g, ' ') : '';
  const l = typeof last === 'string' ? last.trim().replace(/\s+/g, ' ') : '';
  if (!word(f) || !word(l)) return null;
  return `${f} ${l}`.slice(0, 80);
}
