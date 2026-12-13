// Copied from ucg-platform@e62f98a5 supabase/functions/_shared/session-assignments/format.ts — keep in sync by hand
// Shared with the publish-session-assignments edge function (Deno): keep this file pure (no DOM, no Node, no Deno, no import.meta).
// Display helpers for the Session assignments tab.
import type { SaDay, SaModel, SaSessionDef, SaSettings, SaTimeOfDay } from './types';

export const DAY_LABELS: Record<SaDay, string> = { thu: 'Thursday', fri: 'Friday' };
export const DAY_SHORT: Record<SaDay, string> = { thu: 'Thu', fri: 'Fri' };
export const TOD_LABELS: Record<SaTimeOfDay, string> = { morning: 'Morning', afternoon: 'Afternoon', evening: 'Evening' };

/** 'HH:MM' (24h) as "7:30 am". */
export function fmtStart(start: string): string {
  const m = /^(\d{1,2}):(\d{2})/.exec(start);
  if (!m) return start;
  const h = +m[1];
  return `${h % 12 === 0 ? 12 : h % 12}:${m[2]} ${h < 12 ? 'am' : 'pm'}`;
}

export const sessionShort = (s: SaSessionDef): string => `${s.number} · ${DAY_SHORT[s.day]} ${fmtStart(s.start)}`;
export function sessionLabel(m: SaModel, n: number): string {
  const s = m.settings.sessions.find((x) => x.number === n);
  return s ? sessionShort(s) : `Session ${n}`;
}
/** "Session 4 (Fri morning)" */
export const sessionLong = (m: SaModel, n: number): string => `Session ${n} (${DAY_SHORT[m.sessionDay[n]]} ${m.sessionTod[n]})`;

/** "Session 6 · Fri 5:30 pm" for a picker option (reserved capacity). */
export const sessionOption = (s: SaSessionDef): string => `Session ${s.number} · ${DAY_SHORT[s.day]} ${fmtStart(s.start)}`;

/** A session's day and times for one gym: the gym's own times when it runs at a different time than the session default. */
export function sessionTimesFor(settings: SaSettings, sessionNumber: number, gymId: string): { day: SaDay; start: string; stretch: string | null } {
  const s = settings.sessions.find((x) => x.number === sessionNumber);
  if (!s) throw new Error(`Unknown session ${sessionNumber}`);
  const o = s.gymTimes?.[gymId];
  return { day: s.day, start: o?.start ?? s.start, stretch: o?.stretch ?? s.stretch ?? null };
}
