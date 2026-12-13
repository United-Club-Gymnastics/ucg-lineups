// Copied from ucg-platform@e62f98a5 src/lib/session-assignments/sheets.ts — keep in sync by hand
// Picks the sheets the adapter needs out of one parsed workbook (sheet name -> rows).
import type { SheetRows } from './scoreflippers';

export type UploadKey = 'athletes' | 'survey' | 'emails' | 'independents' | 'independentEmails' | 'synchro';

const byName = (sheets: Record<string, SheetRows>, name: string): SheetRows | undefined => {
  const hit = Object.keys(sheets).find((k) => k.trim().toLowerCase() === name.toLowerCase());
  return hit ? sheets[hit] : undefined;
};

/** The rows for an uploaded file: the first sheet, except synchro (the "Partners" sheet). The independents workbook also
 *  carries an "Ind Emails" sheet (Club, Name, Contact Email), found by name, case-insensitively, and returned as `extra`. */
export function pickSheets(key: UploadKey, sheets: Record<string, SheetRows>): { rows: SheetRows | undefined; independentEmails?: SheetRows } {
  const names = Object.keys(sheets);
  // The dedicated independent-emails upload (Registration Email Master workbook): the "Ind Emails" sheet, else the first.
  const rows = (key === 'synchro' && byName(sheets, 'Partners')) || (key === 'independentEmails' && byName(sheets, 'Ind Emails')) || sheets[names[0]];
  return key === 'independents' ? { rows, independentEmails: byName(sheets, 'Ind Emails') } : { rows };
}
