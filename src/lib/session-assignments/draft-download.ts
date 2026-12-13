// Written for lineups (no platform source). What the draft "Download assignments" button hands to `downloadWorkbook`:
// the whole workbook, or just one session's sheet when a session is picked. "DRAFT" stays in the name until Publish exists.
import { assignmentSheets, type SheetModel } from './export';
import type { SaModel, SaPlan } from './types';

export type DownloadSession = 'all' | number;

export function draftDownload(m: SaModel, plan: SaPlan, session: DownloadSession, today: string): { sheets: SheetModel[]; filename: string } {
  const all = assignmentSheets(m, plan);
  if (session === 'all') return { sheets: all, filename: `Session assignments DRAFT ${today}.xlsx` };
  const one = all.filter((s) => s.name === `Session ${session}`);
  return { sheets: one.length ? one : all, filename: `Session assignments DRAFT session ${session} ${today}.xlsx` };
}
