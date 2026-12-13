// Copied from ucg-platform@e62f98a5 src/lib/session-assignments/synchro-filter.test.ts — keep in sync by hand
import { describe, expect, it } from 'vitest';
import { buildModel } from '../../../src/lib/session-assignments/lines';
import { DEFAULT_SYNCHRO_FILTERS, filterSynchro, synchroClubs } from '../../../src/lib/session-assignments/synchro-filter';
import type { SaSynchroRow } from '../../../src/lib/session-assignments/review';
import { scene, settings } from '../../../src/lib/session-assignments/test-helpers';

const m = buildModel(scene([{ key: 'A' }], []), settings());
const row = (a: string, b: string, sa: number | null, sb: number | null, session: number | null): SaSynchroRow =>
  ({ a, b, sessionA: sa, sessionB: sb, session, own: sa === sb, key: `${a}|${b}`, hand: false, waiting: false });
const club: Record<string, string> = { mara: 'Alumni', noor: 'Alumni', ember: 'Summit', fox: 'Riverbend', gale: 'Riverbend', hale: 'Alumni' };
const who = (k: string) => ({ name: k[0].toUpperCase() + k.slice(1) + ' Zed', club: club[k] });
const rows = [row('mara', 'noor', 2, 2, 2), row('ember', 'fox', 2, 5, 3), row('gale', 'hale', 5, 2, 6)];
const f = (p: Partial<typeof DEFAULT_SYNCHRO_FILTERS>) => filterSynchro(rows, who, m, { ...DEFAULT_SYNCHRO_FILTERS, ...p }).map((r) => r.a);

describe('filterSynchro', () => {
  it('no filters: everything', () => expect(f({})).toEqual(['mara', 'ember', 'gale']));
  it('club matches either partner', () => {
    expect(f({ club: 'Alumni' })).toEqual(['mara', 'gale']);
    expect(f({ club: 'Riverbend' })).toEqual(['ember', 'gale']);
  });
  it('session matches the synchro session or either partner\'s T&T session', () => {
    expect(f({ session: 3 })).toEqual(['ember']);
    expect(f({ session: 5 })).toEqual(['ember', 'gale']);
    expect(f({ session: 6 })).toEqual(['gale']);
    expect(f({ session: 1 })).toEqual([]);
  });
  it('search is case-insensitive over names, clubs and session numbers/labels; filters combine', () => {
    expect(f({ query: 'NOOR' })).toEqual(['mara']);
    expect(f({ query: 'riverb' })).toEqual(['ember', 'gale']);
    expect(f({ query: 'session 6' })).toEqual(['gale']);
    expect(f({ query: 'thu' })).not.toEqual([]);
    expect(f({ query: 'nobody' })).toEqual([]);
    expect(f({ club: 'Riverbend', session: 3, query: 'ember' })).toEqual(['ember']);
  });
  it('clubs: both partners\' clubs, A to Z, no duplicates', () => expect(synchroClubs(rows, who)).toEqual(['Alumni', 'Riverbend', 'Summit']));
});
