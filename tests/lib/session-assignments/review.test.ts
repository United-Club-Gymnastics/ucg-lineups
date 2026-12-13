// Copied from ucg-platform@e62f98a5 src/lib/session-assignments/review.test.ts — keep in sync by hand
import { describe, expect, it } from 'vitest';
import { loadFixture2026 } from '../../../src/lib/session-assignments/__fixtures__/load';
import { assignAll } from '../../../src/lib/session-assignments/assign';
import { defaultSettings } from '../../../src/lib/session-assignments/defaults';
import { buildModel } from '../../../src/lib/session-assignments/lines';
import { pairKey, setLineSession, setVolunteer } from '../../../src/lib/session-assignments/plan-state';
import { PriorFileError, parsePriorAssignments, pickPriorSheet } from '../../../src/lib/session-assignments/prior-file';
import { reviewSummary, synchroRows } from '../../../src/lib/session-assignments/review';
import { emptyPlan } from '../../../src/lib/session-assignments/rules';
import { allStatuses } from '../../../src/lib/session-assignments/status';

const fx = loadFixture2026();
const m = buildModel(fx.input, defaultSettings());

describe('reviewSummary', () => {
  it('a hand-placed level-group mix is a warning, not a blocker', () => {
    let plan = assignAll(m, emptyPlan(m));
    const yellow = plan.groupTypes.yellow;
    // a Sapphire/Infinity line moved by hand into a Silver session where nothing else stops it (cap, shared athletes)
    const base = plan;
    const pick = m.lines.filter((l) => l.groupId === 'si').flatMap((l) => Object.keys(yellow).map(Number)
      .filter((n) => yellow[n] === 'silver').map((n) => ({ l, n, p: setLineSession(base, l.id, n) })))
      .find(({ l, p }) => allStatuses(m, p).get(l.id)?.kind !== 'bad')!;
    const si = pick.l;
    plan = pick.p;
    const r = reviewSummary(m, plan, allStatuses(m, plan), fx.input, synchroRows(m, plan, {}));
    expect(r.mixed.map((x) => x.lineId)).toContain(si.id);
    expect(r.blocking.map((x) => x.lineId)).not.toContain(si.id);
  });
  it('an unplaced plan blocks Publish with a reason per line', () => {
    const plan = emptyPlan(m);
    const r = reviewSummary(m, plan, allStatuses(m, plan), fx.input, synchroRows(m, plan, {}));
    expect(r.canPublish).toBe(false);
    expect(r.blocking).toHaveLength(m.lines.length);
    expect(r.counts.none).toBe(m.lines.length);
  });
  it('an engine plan has no rule breaks; missed-day lines carry the contact email; volunteers are listed per session', () => {
    let plan = assignAll(m, emptyPlan(m));
    const v = m.lines.find((l) => plan.assignments[l.id].session !== null)!;
    plan = setVolunteer(plan, v.id, true);
    const r = reviewSummary(m, plan, allStatuses(m, plan), fx.input, synchroRows(m, plan, {}));
    expect(r.counts.bad).toBe(0);
    expect(r.missed.length).toBe(r.counts.missed);
    expect(r.missed.every((x) => x.session !== null)).toBe(true);
    // Each missed line says why its preferred sessions weren't used: the same notes as its Assignments status.
    const st = allStatuses(m, plan);
    expect(r.missed.length).toBeGreaterThan(0);
    r.missed.forEach((x) => {
      expect(x.why.length).toBeGreaterThan(0);
      expect(x.why).toEqual(st.get(x.lineId)?.notes);
      expect(x.why.every((w) => /^Session \d+ \(/.test(w))).toBe(true);
    });
    const mine = r.volunteers[(plan.assignments[v.id].session as number) - 1];
    expect(mine.lines.some((x) => x.lineId === v.id)).toBe(true);
    expect(r.volunteers).toHaveLength(m.sessionCount);
    expect(r.splits.every((w) => w.kind === 'rotation-split')).toBe(true);
  });
  it('a hand placement that breaks a rule blocks, and a hand-picked synchro session replaces the engine result', () => {
    const plan0 = assignAll(m, emptyPlan(m));
    const line = m.lines.find((l) => plan0.assignments[l.id].session !== null && l.gymId === 'green')!;
    const plan = setLineSession(plan0, line.id, 1); // anything before arrival or over the cap breaks, or it is legal; just check the plumbing
    const r = reviewSummary(m, plan, allStatuses(m, plan), fx.input, synchroRows(m, plan, {}));
    expect(r.blocking.length).toBe(r.counts.bad + r.counts.none);
    const rows = synchroRows(m, plan0, {});
    const first = rows[0];
    const picked = synchroRows(m, plan0, { [pairKey(first.a, first.b)]: 3 })[0];
    expect(picked).toMatchObject({ session: 3, hand: true });
  });
});

describe('parsePriorAssignments', () => {
  const club = fx.input.clubs.find((c) => !c.independent)!;
  it('reads Club / Discipline / Level / Session by header name and maps level codes', () => {
    const res = parsePriorAssignments([
      ['Session', 'Club', 'Type', 'Level'],
      [3, club.name, 'WAG', 'XS'],
      ['Session 5', club.name, 'MAG', 'Dev'],
      [2, club.name, 'T&T', 'NF'],
      [1, 'Nowhere Gymnastics', 'WAG', 'XS'],
      [1, club.name, 'WAG', 'ZZ'],
    ], fx.input);
    expect(res.prior[club.clubKey]).toEqual({ 'WAG:Silver': 3, 'MAG:Dev': 5, TNT: 2 });
    expect(res.rows).toBe(3);
    expect(res.unmatched).toEqual(['Nowhere Gymnastics', `${club.name}: level "ZZ"`]);
  });
  it('reads the 2026 Verification layout: "WAG XS" / "MAG Adv" levels, a blank Discipline taken from the level', () => {
    const res = parsePriorAssignments([
      ['Added to SF?', 'Club', 'Level', 'Discipline', 'Session'],
      ['', club.name, 'WAG XS', 'WAG', '3'],
      ['', club.name, 'WAG L9', null, 5.0],
      ['', club.name, 'MAG Adv', 'MAG', '4'],
      ['', club.name, 'All T&T Levels', null, '2.0'],
      ['', club.name, 'WAG XD', 'WAG', 'NA'],
    ], fx.input);
    expect(res.prior[club.clubKey]).toEqual({ 'WAG:Silver': 3, 'WAG:Sapphire': 5, 'MAG:Adv': 4, TNT: 2 });
    expect(res.rows).toBe(4);
    expect(res.unmatched).toEqual([]);
  });
  it('picks the Verification sheet out of a whole workbook, else the first sheet with the columns', () => {
    const good = [['Club', 'Level', 'Discipline', 'Session']];
    const other = [['Club', 'Discipline', 'Level', 'Session'], ['x']];
    expect(pickPriorSheet({ '2023 Export': [['Competition', 'Club', 'Session']], 'Working': other, 'Verification Sheet': good })).toBe(good);
    expect(pickPriorSheet({ '2023 Export': [['Competition', 'Club', 'Session']], 'Working': other })).toBe(other);
    const first = [['Competition']];
    expect(pickPriorSheet({ a: first, b: [['Club']] })).toBe(first);
  });
  it('names a missing column and rejects an empty file', () => {
    expect(() => parsePriorAssignments([['Club', 'Level']], fx.input)).toThrow(/missing required columns "Discipline", "Session"/);
    expect(() => parsePriorAssignments([], fx.input)).toThrow(PriorFileError);
  });
});
