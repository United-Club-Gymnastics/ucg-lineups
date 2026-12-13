// Copied from ucg-platform@e62f98a5 src/lib/session-assignments/workbook.ts — keep in sync by hand
// Thin exceljs reader: workbook bytes -> sheet name -> array-of-arrays (header row first), for the adapter.
import ExcelJS from 'exceljs';

/** One cell as a plain value: rich text and hyperlink text (itself maybe rich text) as a string, a formula as its result,
 *  an error cell (#N/A ...) as null. */
export function cellValue(v: unknown): unknown {
  if (v === null || v === undefined) return null;
  if (typeof v === 'object' && !(v instanceof Date)) {
    const o = v as Record<string, unknown>;
    if (Array.isArray(o.richText)) return (o.richText as { text: string }[]).map((t) => t.text).join('');
    if ('error' in o) return null;
    if ('result' in o) return cellValue(o.result);
    if ('text' in o) return cellValue(o.text);
  }
  return v;
}

export async function readWorkbookSheets(data: ArrayBuffer | Uint8Array): Promise<Record<string, unknown[][]>> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(data as ArrayBuffer);
  const out: Record<string, unknown[][]> = {};
  wb.eachSheet((ws) => {
    const rows: unknown[][] = [];
    const width = ws.columnCount;
    ws.eachRow({ includeEmpty: false }, (row) => {
      const vals: unknown[] = [];
      for (let c = 1; c <= width; c++) vals.push(cellValue(row.getCell(c).value));
      rows.push(vals);
    });
    out[ws.name] = rows;
  });
  return out;
}
