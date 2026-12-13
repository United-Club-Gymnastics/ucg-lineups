// Ported from ucg-platform@e62f98a5 src/lib/xlsx-download.ts — keep in sync by hand
// Builds a multi-sheet workbook from plain `SheetModel` data and downloads it. exceljs is imported on demand so it stays out of the main bundle.
// Changed: `SheetModel` comes from the session-assignments export module (the platform's `host-export.ts` was not copied); creator text.
import type { SheetModel } from './session-assignments/export';

export type { SheetModel };

function writeSheet(wb: import('exceljs').Workbook, sheet: SheetModel): void {
  const ws = wb.addWorksheet(sheet.name.slice(0, 31), { views: [{ state: 'frozen', ySplit: 1 }] });
  ws.columns = sheet.columns.map((header, i) => ({
    header,
    width: Math.min(40, Math.max(10, header.length + 2, ...sheet.rows.map((r) => String(r[i] ?? '').length + 2))),
  }));
  ws.getRow(1).font = { bold: true };
  for (const row of sheet.rows) ws.addRow(row);
}

/** Builds a workbook from `sheets` and triggers a browser download as `filename` (include the .xlsx extension). */
export async function downloadWorkbook(sheets: SheetModel[], filename: string): Promise<void> {
  const { Workbook } = await import('exceljs');
  const wb = new Workbook();
  wb.creator = 'UCG Lineups';
  wb.created = new Date();
  for (const sheet of sheets) writeSheet(wb, sheet);
  const buffer = await wb.xlsx.writeBuffer();
  const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
