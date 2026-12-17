/** UTF-8 byte order mark: tells Excel the file is UTF-8, so Hebrew and Russian text is not garbled. */
export const UTF8_BOM = '﻿';

function escapeCell(v: string): string {
  return /[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
}

/** CSV text (CRLF rows) for a header and rows. */
export function buildCsv(header: string[], rows: string[][]): string {
  return [header, ...rows].map((row) => row.map(escapeCell).join(',')).join('\r\n');
}

/** The text of a downloaded CSV file: the rows behind a BOM so spreadsheets read it as UTF-8. */
export function csvFileText(header: string[], rows: string[][]): string {
  return UTF8_BOM + buildCsv(header, rows);
}
