// Copied from ucg-platform@e62f98a5 src/lib/session-assignments/request-chips.ts — keep in sync by hand
// The "Request" chips of the Assignments table (Julia 2026-11-12, prototype docs/plans/2026-11-12-sa-request-chips-prototype.html): how a line's
// survey request fits each session. Pure, so the table and tests share it.
import type { SaLine, SaModel } from './types';

export type RequestMatch = 'both' | 'day' | 'none';

/** How session `n` fits the line's request: 'both' = preferred day AND time of day, 'day' = preferred day only, 'none' = not the day (the right time on
 *  another day counts for nothing). No preference counts as a match: no answers, or day / time null or 'none', fits every day / time. */
export function requestMatch(m: Pick<SaModel, 'sessionDay' | 'sessionTod'>, line: Pick<SaLine, 'answers'>, n: number): RequestMatch {
  const a = line.answers;
  const dayOk = !a || !a.day || a.day === 'none' || a.day === m.sessionDay[n];
  if (!dayOk) return 'none';
  const timeOk = !a || !a.time || a.time === 'none' || a.time === m.sessionTod[n];
  return timeOk ? 'both' : 'day';
}

/** The chip's spoken description, e.g. "can make, preferred day and time, assigned". */
export function chipStates(can: boolean, match: RequestMatch, assigned: boolean): string {
  return [can ? 'can make' : 'can’t make', match === 'both' ? 'preferred day and time' : match === 'day' ? 'preferred day' : '', assigned ? 'assigned' : ''].filter(Boolean).join(', ');
}
