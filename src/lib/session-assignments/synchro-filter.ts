// Copied from ucg-platform@e62f98a5 src/lib/session-assignments/synchro-filter.ts — keep in sync by hand
// Synchro pairs sub-tab filters (Julia 2026-11-12): club, session and a search box over the pairs shown. Pure.
import { sessionLabel } from './format';
import type { SaSynchroRow } from './review';
import type { SaModel } from './types';

export interface SaSynchroFilters { club: string; session: 'all' | number; query: string }
export const DEFAULT_SYNCHRO_FILTERS: SaSynchroFilters = { club: 'all', session: 'all', query: '' };

export type PairInfo = (personKey: string) => { name: string; club: string };

/** The pairs that match: the club is either partner's; the session is the synchro session or either partner's T&T session; the search is
 *  case-insensitive over both names, both clubs and the session numbers and labels the row shows. */
export function filterSynchro(rows: SaSynchroRow[], who: PairInfo, model: SaModel | null, f: SaSynchroFilters): SaSynchroRow[] {
  const q = f.query.trim().toLowerCase();
  return rows.filter((r) => {
    const a = who(r.a); const b = who(r.b);
    if (f.club !== 'all' && a.club !== f.club && b.club !== f.club) return false;
    const sessions = [r.sessionA, r.sessionB, r.session].filter((n): n is number => n !== null);
    if (f.session !== 'all' && !sessions.includes(f.session)) return false;
    if (!q) return true;
    const text = [a.name, b.name, a.club, b.club, ...sessions.flatMap((n) => [`session ${n}`, String(n), model ? sessionLabel(model, n) : ''])].join(' ').toLowerCase();
    return text.includes(q);
  });
}

/** Every club of either partner, A to Z. */
export function synchroClubs(rows: SaSynchroRow[], who: PairInfo): string[] {
  return [...new Set(rows.flatMap((r) => [who(r.a).club, who(r.b).club]).filter(Boolean))].sort((x, y) => x.localeCompare(y, 'en'));
}

