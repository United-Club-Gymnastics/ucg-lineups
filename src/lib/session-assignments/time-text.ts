// Written for ucg-lineups (not copied). Session times are stored as 'HH:MM' (24 h, what the engine reads) but typed and shown the way
// the Exports schedule does it: "7:30 AM". Typing is tidied by `formatTime` (src/lib/schedule.ts).
import { formatTime } from '../schedule';

/** 'HH:MM' -> "7:30 AM". Anything else is returned as is. */
export function hmToText(hm: string | undefined): string {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hm ?? '');
  if (!m) return hm ?? '';
  const h = Number(m[1]);
  return `${h % 12 === 0 ? 12 : h % 12}:${m[2]} ${h < 12 ? 'AM' : 'PM'}`;
}

/** Typed text -> 'HH:MM'; '' for empty; null when it is not a time. */
export function textToHm(raw: string): string | '' | null {
  const t = formatTime(raw);
  if (t === '') return '';
  const m = /^(\d{1,2}):(\d{2}) (AM|PM)$/.exec(t);
  if (!m) return null;
  const h = (Number(m[1]) % 12) + (m[3] === 'PM' ? 12 : 0);
  return `${String(h).padStart(2, '0')}:${m[2]}`;
}
