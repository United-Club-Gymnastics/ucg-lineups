// Copied from ucg-platform@e62f98a5 src/lib/session-assignments/row-details.ts — keep in sync by hand
// Assignments sub-tab, two-line rows (prototype A, Julia 2026-11-11): the small tags in the Details column that say
// what is inside a line's Details row, and the wording of its survey answers. Pure, so the table and tests share it.
import { ARRIVAL_LABELS, type SaAnswers, type SaGrouping } from './types';

export interface RowTagInput {
  volunteer: boolean;
  notes: string;
  answers: SaAnswers | null;
  conflicts: number;
  synchroPartners: number;
  grouping: SaGrouping;
}

/** Tags in display order. "Volunteer" mirrors the row's checkbox; the rest point at what Details holds. */
export function rowTags(r: RowTagInput): string[] {
  const out: string[] = [];
  if (r.volunteer) out.push('Volunteer');
  if (r.notes.trim()) out.push('Notes');
  if (!r.answers) out.push('No answers');
  if (r.conflicts > 0) out.push(`Shares (${r.conflicts})`);
  if (r.synchroPartners > 0) out.push('Synchro');
  if (r.grouping === 'day') out.push('Day first');
  else if (r.grouping === 'separate') out.push('Keep apart');
  return out;
}

/**
 * The survey answers as two labelled lines. Arrival is when they arrive by, not a request (Julia 2026-11-11), so it
 * reads "Arrives", and the day/time preference reads "Prefers". Null when the club gave no answers.
 */
export function surveyLines(a: SaAnswers | null): { arrives: string; prefers: string } | null {
  if (!a) return null;
  const arrives = a.earliestSession ? `First session ${a.earliestSession}` : a.arrival ? ARRIVAL_LABELS[a.arrival] : 'No arrival answer';
  const day = a.day === 'thu' ? 'Thursday' : a.day === 'fri' ? 'Friday' : 'Any day';
  const time = a.time && a.time !== 'none' ? a.time : 'any time';
  return { arrives, prefers: `${day} · ${time}` };
}

/** How many status lines are left once the row shows the badge and the first reason. */
export function moreReasons(st: { problems?: string[]; warnings?: string[]; notes?: string[] } | undefined): number {
  if (!st) return 0;
  const reasons = (st.problems?.length ?? 0) + (st.warnings?.length ?? 0);
  return Math.max(0, reasons - 1) + (st.notes?.length ?? 0);
}
