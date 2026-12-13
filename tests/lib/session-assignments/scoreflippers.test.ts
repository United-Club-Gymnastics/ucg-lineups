// Copied from ucg-platform@e62f98a5 src/lib/session-assignments/scoreflippers.test.ts — keep in sync by hand
import { describe, expect, it } from 'vitest';
import { adaptScoreFlippers, SaImportError, type SheetRows } from '../../../src/lib/session-assignments/scoreflippers';

const ATH_HEADER = ['Athlete', 'Club', 'Club-Short', 'Team', 'Type', 'Event', 'Status', 'Level', 'Age', 'Scratch', 'Member'];
const ath = (name: string, club: string, type: string, event: string, status: string, level: string, scratch = false): unknown[] =>
  [name, club, 'x', club, type, event, status, level, 20, scratch, '1'];

const athletes: unknown[][] = [
  ATH_HEADER,
  ath('Ann', 'Club A', 'WAG', 'VAULT', 'Included', 'XP'),
  ath('Ann', 'Club A', 'WAG', 'BARS', 'Included', 'XP'),
  ath('Ann', 'Club A', 'WAG', 'BEAM', 'Scratched', 'XP', false), // scratched by Status
  ath('Ann', 'Club A', 'WAG', 'FLOOR', 'Included', 'XP', true), // Scratch tick ignored: still counts
  ath('Bo', 'Club A', 'MAG', 'FLOOR MENS', 'Included', 'Adv'),
  ath('Cy', 'Club A', 'T&T', 'TUMBLING', 'Included', 'NF'),
  ath('Cy', 'Club A', 'T&T', 'TRAMPOLINE', 'Included', 'HF'),
];

const SURVEY_HEADER = ['Type', 'Club', 'Target', 'Type', 'Survey', 'Response', 'Respondent'];

describe('ScoreFlippers adapter: athletes', () => {
  it('counts only apparatus with Status = Included and ignores the Scratch tick', () => {
    const { input } = adaptScoreFlippers({ athletes });
    const ann = input.athletes.find((a) => a.name === 'Ann');
    expect(ann?.apparatus).toEqual(['VT', 'UB', 'FX']);
    expect(ann?.levelId).toBe('Platinum');
    expect(input.athletes.find((a) => a.name === 'Cy')?.levelId).toBe('HF'); // T&T: highest level wins
  });

  it('matches columns by header name, not position', () => {
    const order = [10, 3, 7, 0, 5, 1, 4, 6, 9, 8, 2];
    const shuffled = athletes.map((r) => order.map((i) => r[i]));
    expect(adaptScoreFlippers({ athletes: shuffled }, { loadedAt: 'x' }).input).toEqual(adaptScoreFlippers({ athletes }, { loadedAt: 'x' }).input);
  });

  it('accepts row objects as well as arrays', () => {
    const objs = athletes.slice(1).map((r) => Object.fromEntries(ATH_HEADER.map((h, i) => [h, r[i]])));
    expect(adaptScoreFlippers({ athletes: objs }, { loadedAt: 'x' }).input).toEqual(adaptScoreFlippers({ athletes }, { loadedAt: 'x' }).input);
  });

  it('stops and names a missing required column', () => {
    const noLevel = athletes.map((r) => r.filter((_, i) => i !== 7));
    expect(() => adaptScoreFlippers({ athletes: noLevel })).toThrow(SaImportError);
    expect(() => adaptScoreFlippers({ athletes: noLevel })).toThrow(/"Level"/);
  });

  it('returns an unknown level code as an unmapped item instead of throwing', () => {
    const rows = [...athletes, ath('Di', 'Club A', 'WAG', 'VAULT', 'Included', 'ZZ'), ath('Ed', 'Club A', 'WAG', 'VAULT', 'Included', 'ZZ')];
    const { input, unmapped } = adaptScoreFlippers({ athletes: rows });
    expect(unmapped).toEqual([{ kind: 'level', code: 'ZZ', count: 2 }]);
    expect(input.athletes.some((a) => a.name === 'Di')).toBe(false);
    expect(input.warnings.some((w) => w.kind === 'unmapped-level')).toBe(true);
    // the admin's confirmed mapping resolves it
    const mapped = adaptScoreFlippers({ athletes: rows }, { levelMap: { ZZ: 'Diamond' } });
    expect(mapped.unmapped).toEqual([]);
    expect(mapped.input.athletes.find((a) => a.name === 'Di')?.levelId).toBe('Diamond');
  });

  it('maps the level codes in the spec', () => {
    const codes: [string, string][] = [['XS', 'Silver'], ['XG', 'Gold'], ['Gold', 'Gold'], ['XP', 'Platinum'], ['XD', 'Diamond'], ['XSa', 'Sapphire'], ['L9', 'Sapphire'], ['Open', 'Infinity'], ['Dev', 'Dev'], ['Int', 'Int'], ['IF', 'IF']];
    const rows = [ATH_HEADER, ...codes.map(([c], i) => ath(`P${i}`, 'Club A', c === 'Dev' || c === 'Int' ? 'MAG' : c === 'IF' ? 'T&T' : 'WAG', c === 'IF' ? 'TUMBLING' : 'VAULT', 'Included', c))];
    const { input, unmapped } = adaptScoreFlippers({ athletes: rows });
    expect(unmapped).toEqual([]);
    expect(input.athletes.map((a) => a.levelId)).toEqual(codes.map(([, l]) => l));
  });

  it('warns about unmatched synchro partners, rotation splits, missing emails and surveys', () => {
    const many = Array.from({ length: 15 }, (_, i) => ath(`M${i}`, 'Club B', 'MAG', 'FLOOR MENS', 'Included', 'Dev'));
    const wag = Array.from({ length: 13 }, (_, i) => ath(`W${i}`, 'Club B', 'WAG', 'VAULT', 'Included', 'XD'));
    const tnt = [ath('Cy', 'Club A', 'T&T', 'SYNCHRONIZED TRAMPOLINE', 'Included', 'NF'), ath('Dee', 'Club A', 'T&T', 'SYNCHRONIZED TRAMPOLINE', 'Included', 'NF')];
    const synchro: unknown[][] = [['Level', 'Club 1', 'Athlete 1', 'Club 2', 'Athlete 2'], ['NF', 'Club A', 'Cy', 'Club A', 'Dee'], ['NF', 'Club A', 'Cy', 'Club Z', 'Nobody']];
    const { input } = adaptScoreFlippers({ athletes: [ATH_HEADER, ...many, ...wag, ...tnt], synchro, emails: [['Club', 'Email'], ['Club A', 'a@example.test']] });
    const kinds = input.warnings.map((w) => w.kind);
    expect(input.pairs).toEqual([{ a: 'Cy|Club A', b: 'Dee|Club A' }]);
    expect(kinds).toContain('synchro-unmatched');
    expect(input.warnings.filter((w) => w.kind === 'rotation-split')).toHaveLength(2); // MAG > 14 and WAG > 12
    expect(input.warnings.some((w) => w.kind === 'no-email' && w.ref === 'Club B')).toBe(true);
    expect(input.warnings.some((w) => w.kind === 'no-survey')).toBe(true);
    expect(input.clubs.find((c) => c.clubKey === 'Club A')?.email).toBe('a@example.test');
  });
});

describe('ScoreFlippers adapter: survey', () => {
  const clubAthletes: unknown[][] = [ATH_HEADER, ath('Ann', 'Club A', 'WAG', 'VAULT', 'Included', 'XP'), ath('Bo', 'Club A', 'MAG', 'FLOOR MENS', 'Included', 'Adv'), ath('Cy', 'Club A', 'T&T', 'TUMBLING', 'Included', 'NF')];

  it('reads the 2026 questions (day, first session, grouping, notes)', () => {
    const survey: SheetRows = [
      SURVEY_HEADER,
      ['Team MC', 'Club A', 'XP', 'WAG', 'Session Preferences', 'Friday', 'Pat'],
      ['Team MC', 'Club A', 'XP', 'WAG', 'Session Requirement', 'Thursday Session 3 (5:30p)', 'Pat'],
      ['Team MC', 'Club A', 'XP', 'WAG', 'Grouping Priority', 'Keeping our Teams in Separate Sessions is MORE Important', 'Pat'],
      ['Team MC', 'Club A', 'XP', 'WAG', 'Session Request Notes', 'We have a UCG volunteer', 'Pat'],
      ['Team MC', 'Club A', 'Adv', 'MAG', 'Session Preferences', 'No Preference', 'Pat'],
      ['Team MC', 'Club A', 'All Levels', 'T&T', 'Session Preferences', 'Thursday', 'Pat'],
    ];
    const { input, unmapped } = adaptScoreFlippers({ athletes: clubAthletes, survey });
    expect(unmapped).toEqual([]);
    const club = input.clubs.find((c) => c.clubKey === 'Club A');
    expect(club?.grouping).toBe('separate');
    expect(club?.notes).toContain('volunteer');
    const wag = input.surveys.find((s) => s.key === 'WAG:Platinum')?.answers;
    expect(wag).toEqual({ arrival: 'sometime-thursday', day: 'fri', time: 'none', earliestSession: 3 });
    expect(input.surveys.find((s) => s.key === 'MAG:Adv')?.answers.day).toBe('none');
    expect(input.surveys.find((s) => s.key === 'TNT')?.answers.day).toBe('thu');
  });

  it('reads the 2027 five questions (arrival, day, time, grouping, notes), MAG and T&T asked once', () => {
    const survey: SheetRows = [
      SURVEY_HEADER,
      ['Team MC', 'Club A', 'XP', 'WAG', 'When will your team arrive?', 'Wednesday after 8pm', 'Pat'],
      ['Team MC', 'Club A', 'XP', 'WAG', 'Preferred day to compete', 'Thursday', 'Pat'],
      ['Team MC', 'Club A', 'XP', 'WAG', 'Preferred time of day', 'Evening', 'Pat'],
      ['Team MC', 'Club A', 'All Levels', 'MAG', 'Preferred day to compete', 'Friday', 'Pat'],
      ['Team MC', 'Club A', 'All Levels', 'T&T', 'When will your team arrive?', 'Friday before 5pm', 'Pat'],
      ['Team MC', 'Club A', 'All Levels', 'T&T', 'Which matters more: grouping priority', 'Meeting our Preferred Day is MORE Important', 'Pat'],
      ['Team MC', 'Club A', 'All Levels', 'T&T', 'Anything else we should know? (notes)', 'Late flight', 'Pat'],
    ];
    const { input, unmapped } = adaptScoreFlippers({ athletes: clubAthletes, survey });
    expect(unmapped).toEqual([]);
    expect(input.surveys.find((s) => s.key === 'WAG:Platinum')?.answers).toEqual({ arrival: 'wednesday-after-8pm', day: 'thu', time: 'evening' });
    expect(input.surveys.find((s) => s.key === 'MAG')?.answers.day).toBe('fri');
    expect(input.surveys.find((s) => s.key === 'TNT')?.answers.arrival).toBe('friday-before-5pm');
    expect(input.clubs[0].grouping).toBe('day');
    expect(input.clubs[0].notes).toBe('Late flight');
  });

  it('returns an unrecognised question as unmapped, and an admin mapping resolves it', () => {
    const survey: SheetRows = [SURVEY_HEADER, ['Team MC', 'Club A', 'XP', 'WAG', 'Hotel block code', 'ABC', 'Pat']];
    expect(adaptScoreFlippers({ athletes: clubAthletes, survey }).unmapped).toEqual([{ kind: 'question', code: 'Hotel block code', count: 1 }]);
    const r = adaptScoreFlippers({ athletes: clubAthletes, survey }, { questionMap: { 'Hotel block code': 'notes' } });
    expect(r.unmapped).toEqual([]);
    expect(r.input.clubs[0].notes).toBe('ABC');
  });
});

describe('ScoreFlippers adapter: independents', () => {
  const rows: unknown[][] = [
    ATH_HEADER,
    ath('Ind One', 'Independent Community Athlete', 'WAG', 'VAULT', 'Included', 'XP'),
    ath('Ind One', 'Independent Community Athlete', 'MAG', 'FLOOR MENS', 'Included', 'Dev'),
    ath('Ind Two', 'Independent Student Athlete', 'WAG', 'VAULT', 'Included', 'XD'),
  ];
  const form: unknown[][] = [
    ['Name', 'Discipline', 'Preferred Day', 'Preferred Time', 'Arrival', 'Notes', 'Updated'],
    ['Ind One', 'All', 'Thursday', 'Morning', 'Wednesday by noon', null, null],
    ['Ind One', 'MAG', 'Friday', 'Evening', 'Friday before 5pm', 'MAG only late', null],
  ];

  it('a discipline row wins over All; each independent is their own club', () => {
    const { input } = adaptScoreFlippers({ athletes: rows, independents: form, independentEmails: [['Club', 'Name', 'Contact Email'], ['x', 'Ind One', 'one@example.test']] });
    const one = input.clubs.find((c) => c.name === 'Ind One');
    expect(one).toMatchObject({ independent: true, email: 'one@example.test', clubKey: 'ind:Ind One', notes: 'MAG only late' });
    const get = (key: string) => input.surveys.find((s) => s.clubKey === 'ind:Ind One' && s.key === key)?.answers;
    expect(get('WAG')).toEqual({ arrival: 'wednesday-by-noon', day: 'thu', time: 'morning' });
    expect(get('MAG')).toEqual({ arrival: 'friday-before-5pm', day: 'fri', time: 'evening' });
    expect(get('TNT')).toBeDefined(); // "All" covers disciplines without their own row
  });

  it('warns about independents with no answers or no email', () => {
    const { input } = adaptScoreFlippers({ athletes: rows, independents: form });
    expect(input.warnings.some((w) => w.kind === 'independent-no-answers' && w.ref === 'Ind Two')).toBe(true);
    expect(input.warnings.filter((w) => w.kind === 'no-email')).toHaveLength(2);
  });
  it('reads the League Communications export as the club emails file', () => {
    const emails = [
      ['', 'Name', 'Club', 'Contact', 'Role', 'Season', 'State'],
      [null, '', 'Club A', 'a@example.test; a2@example.test', 'Club Email', '', 'Oregon'],
      [null, 'Pat', 'Club A', 'pat@example.test', 'Coach', '', 'Oregon'],
      [null, '=SUBTOTAL(3,B2:B3)', '', '', '', '', ''],
    ];
    const { input } = adaptScoreFlippers({ athletes, emails });
    expect(input.clubs.find((c) => c.name === 'Club A')?.email).toBe('a@example.test, a2@example.test');
    expect(input.warnings.some((w) => w.kind === 'no-email' && w.ref === 'Club A')).toBe(false);
  });
});
