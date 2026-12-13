// Copied from ucg-platform@e62f98a5 src/lib/session-assignments/sheets.test.ts — keep in sync by hand
import { describe, expect, it } from 'vitest';
import { adaptScoreFlippers } from '../../../src/lib/session-assignments/scoreflippers';
import { pickSheets } from '../../../src/lib/session-assignments/sheets';
import athletes from '../../../src/lib/session-assignments/__fixtures__/2026/athletes.json';
import independents from '../../../src/lib/session-assignments/__fixtures__/2026/independents.json';
import indEmails from '../../../src/lib/session-assignments/__fixtures__/2026/independent-emails.json';

type Table = { header: string[]; rows: unknown[][] };
const sheet = (t: Table): unknown[][] => [t.header, ...t.rows];

describe('pickSheets', () => {
  const book = { Requests: sheet(independents as Table), 'ind emails ': sheet(indEmails as Table), Other: [['x']] };
  it('finds the Ind Emails sheet by name, ignoring case and spaces, for the independents file', () => {
    const r = pickSheets('independents', book);
    expect(r.rows).toBe(book.Requests);
    expect(r.independentEmails).toBe(book['ind emails ']);
    expect(pickSheets('independents', { Requests: book.Requests }).independentEmails).toBeUndefined();
  });
  it('other files read the first sheet; synchro prefers "Partners"', () => {
    expect(pickSheets('athletes', book).independentEmails).toBeUndefined();
    expect(pickSheets('synchro', { A: [['a']], Partners: [['p']] }).rows).toEqual([['p']]);
    expect(pickSheets('synchro', { A: [['a']] }).rows).toEqual([['a']]);
  });
  it('the dedicated independent-emails file reads its "Ind Emails" sheet, else the first sheet', () => {
    const master = { Other: [['x']], 'IND EMAILS': sheet(indEmails as Table) };
    expect(pickSheets('independentEmails', master).rows).toBe(master['IND EMAILS']);
    const only = { Emails: sheet(indEmails as Table) };
    expect(pickSheets('independentEmails', only).rows).toBe(only.Emails);
    expect(pickSheets('independentEmails', master).independentEmails).toBeUndefined();
  });
  it('with the sheet passed to the adapter the independents have their contact emails', () => {
    const withEmails = adaptScoreFlippers({ athletes: sheet(athletes as Table), independents: book.Requests, independentEmails: pickSheets('independents', book).independentEmails }).input;
    const without = adaptScoreFlippers({ athletes: sheet(athletes as Table), independents: book.Requests }).input;
    const noEmail = (i: typeof withEmails) => i.clubs.filter((c) => c.independent && !c.email).length;
    expect(noEmail(without)).toBeGreaterThan(0);
    expect(noEmail(withEmails)).toBeLessThan(noEmail(without));
    expect(withEmails.warnings.filter((w) => w.kind === 'no-email' && /independent/.test(w.message)).length).toBeLessThan(without.warnings.filter((w) => w.kind === 'no-email' && /independent/.test(w.message)).length);
  });
});
