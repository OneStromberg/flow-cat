const WEEK = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** ['Sun','Mon','Tue','Wed','Thu'] → "Sun–Thu"; fewer than three days in a row are listed; all seven → "Every day". */
export function dayRanges(days: string[]): string {
  if (days.some((d) => !WEEK.includes(d))) return days.join(', ');
  const on = WEEK.map((d) => days.includes(d));
  if (on.every(Boolean)) return 'Every day';
  const parts: string[] = [];
  WEEK.forEach((day, i) => {
    if (!on[i] || on[(i + 6) % 7]) return; // only where a run begins
    const run = [day];
    for (let j = i + 1; on[j % 7]; j++) run.push(WEEK[j % 7]);
    parts.push(run.length > 2 ? `${run[0]}–${run[run.length - 1]}` : run.join(', '));
  });
  return parts.join(', ');
}
