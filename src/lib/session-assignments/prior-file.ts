// Copied from ucg-platform@e62f98a5 src/lib/session-assignments/prior-file.ts — keep in sync by hand
// Reads a previous year's real assignments (the old "Verification" layout: one row per club, discipline and level, with
// the session) into the comparison shape `scenarioFromPrior` scores (spec §3.1, §4 compare.ts).
// Header names are matched, not positions. Needs Club, Discipline (or Type), Level and Session columns; an independent
// athlete's row also needs a Name or Athlete column.
import type { SaPriorAssignments } from './compare';
import { DEFAULT_LEVEL_CODES } from './scoreflippers';
import type { SaInput } from './types';

const norm = (s: unknown): string => String(s ?? '').trim().toLowerCase().replace(/[^a-z0-9&]+/g, '');
const str = (v: unknown): string => (v === null || v === undefined ? '' : String(v).trim());

export interface PriorFileResult {
  prior: SaPriorAssignments;
  rows: number; // rows that gave a session
  unmatched: string[]; // clubs / levels the current input doesn't have, for the report
}

export class PriorFileError extends Error {}

function discOf(v: unknown): 'WAG' | 'MAG' | 'TNT' | null {
  const t = norm(v);
  if (t.startsWith('wag') || t === 'w') return 'WAG';
  if (t.startsWith('mag') || t === 'm') return 'MAG';
  if (t === 'tnt' || t === 't&t' || t.startsWith('trampoline') || t.startsWith('tt')) return 'TNT';
  return null;
}

const REQUIRED = { club: ['Club', 'Team'], disc: ['Discipline', 'Type'], level: ['Level'], session: ['Session', 'Session Number', 'Session #'] };
const hasRequired = (rows: ReadonlyArray<ReadonlyArray<unknown>> | undefined): boolean =>
  !!rows?.length && Object.values(REQUIRED).every((names) => rows[0].some((h) => names.map(norm).includes(norm(h))));

/** The sheet to read from a whole workbook: a "Verification" sheet (the 2026 workbook keeps dozens of working tabs), else the
 *  first sheet with Club / Discipline / Level / Session headers, else the first sheet (which then names what is missing). */
export function pickPriorSheet(sheets: Record<string, ReadonlyArray<ReadonlyArray<unknown>>>): ReadonlyArray<ReadonlyArray<unknown>> {
  const names = Object.keys(sheets);
  const hit = names.find((n) => /verification/i.test(n) && hasRequired(sheets[n])) ?? names.find((n) => hasRequired(sheets[n]));
  return sheets[hit ?? names[0]] ?? [];
}

export function parsePriorAssignments(rows: ReadonlyArray<ReadonlyArray<unknown>>, input: SaInput, levelMap: Record<string, string> = {}): PriorFileResult {
  if (!rows.length) throw new PriorFileError('The previous-year file is empty.');
  const headers = rows[0].map(norm);
  const col = (...names: string[]) => headers.findIndex((h) => names.map(norm).includes(h));
  const c = { club: col(...REQUIRED.club), disc: col(...REQUIRED.disc), level: col(...REQUIRED.level), session: col(...REQUIRED.session), name: col('Athlete', 'Name') };
  const missing = [['Club', c.club], ['Discipline', c.disc], ['Level', c.level], ['Session', c.session]].filter(([, i]) => i === -1).map(([n]) => `"${n}"`);
  if (missing.length) throw new PriorFileError(`Previous-year file: missing required column${missing.length === 1 ? '' : 's'} ${missing.join(', ')}`);

  const levelCodes: Record<string, string> = { ...DEFAULT_LEVEL_CODES };
  Object.entries(levelMap).forEach(([k, v]) => { levelCodes[k.toUpperCase()] = v; });
  const clubKeys = new Map(input.clubs.filter((x) => !x.independent).map((x) => [norm(x.name), x.clubKey]));
  const indKeys = new Map(input.clubs.filter((x) => x.independent).map((x) => [norm(x.name), x.clubKey]));
  const prior: SaPriorAssignments = {};
  const unmatched = new Set<string>();
  let used = 0;
  rows.slice(1).forEach((r) => {
    const club = str(r[c.club]);
    // a blank Discipline is read from the level ("WAG XP", "All T&T Levels"), as some 2026 rows have
    const disc = discOf(r[c.disc]) ?? discOf(r[c.level]) ?? (/t&t|tnt/i.test(str(r[c.level])) ? 'TNT' : null);
    const n = /\d+/.exec(str(r[c.session]));
    if (!club || !disc || !n) return;
    const key = /^independent/i.test(club) && c.name !== -1 ? indKeys.get(norm(r[c.name])) : clubKeys.get(norm(club));
    if (!key) { unmatched.add(club); return; }
    // T&T has one answer per club; MAG and WAG are per level
    let lk = 'TNT';
    if (disc !== 'TNT') {
      const code = str(r[c.level]);
      // "WAG XS" / "MAG Adv": the discipline prefix is dropped before the code lookup
      const level = levelCodes[code.toUpperCase()] ?? levelCodes[code.replace(/^(wag|mag)\s+/i, '').toUpperCase()];
      if (!level) { unmatched.add(`${club}: level "${code}"`); return; }
      lk = `${disc}:${level}`;
    }
    (prior[key] ??= {})[lk] = +n[0];
    used++;
  });
  return { prior, rows: used, unmatched: [...unmatched] };
}
