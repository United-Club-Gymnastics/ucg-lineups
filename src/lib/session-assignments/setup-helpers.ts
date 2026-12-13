// Copied from ucg-platform@e62f98a5 src/components/session-assignments/setup-helpers.ts — keep in sync by hand
import type { SaDay, SaSettings } from './types';

/** The session numbers on each day, in day order of first appearance. */
export function sessionsOfDays(s: SaSettings): { day: SaDay; numbers: number[] }[] {
  const out: { day: SaDay; numbers: number[] }[] = [];
  s.sessions.forEach((x) => {
    const d = out.find((o) => o.day === x.day);
    if (d) d.numbers.push(x.number); else out.push({ day: x.day, numbers: [x.number] });
  });
  return out;
}
