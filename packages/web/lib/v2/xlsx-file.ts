import type ExcelJS from 'exceljs';

/** A spreadsheet download. Names may be Hebrew or Russian, so the UTF-8 form is sent with a plain fallback. */
export async function xlsxFile(wb: ExcelJS.Workbook, name: string): Promise<Response> {
  const plain = name.replace(/[^\x20-\x7e]/g, '').replace(/["\\]/g, '').replace(/\s+/g, ' ').trim();
  return new Response(await wb.xlsx.writeBuffer(), {
    headers: {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `attachment; filename="${plain}"; filename*=UTF-8''${encodeURIComponent(name)}`,
      'Cache-Control': 'no-store',
    },
  });
}
