/**
 * Worker screens are used by older people: scale the whole UI up (moderately — many already use phone zoom). Tailwind sizes are in rem,
 * so one root font-size bumps text, gaps, padding and tap targets together.
 * Also replaces the browser's tiny dropdown arrow with a big, clearly spaced chevron.
 * Rendered only on worker-facing routes; the admin panel keeps the default look.
 */
const CHEVRON = `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23374151' stroke-width='2.5' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E")`;
const CSS = `
html{font-size:112.5%}
select,[data-chevron]{appearance:none;-webkit-appearance:none;background-image:${CHEVRON};background-repeat:no-repeat;background-position:right .875rem center;background-size:1.25rem;padding-right:2.75rem}
[dir=rtl] select,[dir=rtl] [data-chevron]{background-position:left .875rem center;padding-right:.75rem;padding-left:2.75rem}
`;

export function LargeUi() {
  return <style>{CSS}</style>;
}
