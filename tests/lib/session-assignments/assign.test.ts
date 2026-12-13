// Copied from ucg-platform@e62f98a5 src/lib/session-assignments/assign.test.ts — keep in sync by hand
import { describe, expect, it } from 'vitest';
import { assignAll, localSearch, mulberry32, planValue, swapPass } from '../../../src/lib/session-assignments/assign';
import { scenarioFromPrior } from '../../../src/lib/session-assignments/compare';
import { buildModel } from '../../../src/lib/session-assignments/lines';
import { emptyPlan, ruleBreaks } from '../../../src/lib/session-assignments/rules';
import { allStatuses, lineStatus, statusCounts } from '../../../src/lib/session-assignments/status';
import { synchroPlan } from '../../../src/lib/session-assignments/synchro';
import { ans, scene, settings, wagTeam } from '../../../src/lib/session-assignments/test-helpers';
import type { SaModel, SaPlan, SaSettings } from '../../../src/lib/session-assignments/types';

// Green gym with a cap of 10 per apparatus. Y (8 routines) wants Thursday; Z1..Z3 (5 routines each, no preference)
// sit in the three Thursday sessions, so Y cannot fit there until a Z moves out.
function swapScene(): { m: SaModel; plan: SaPlan; y: string } {
  const s: SaSettings = settings();
  s.gyms = s.gyms.map((g) => (g.id === 'green' ? { ...g, cap: 10 } : g));
  const input = scene(
    [{ key: 'Y' }, { key: 'Z1' }, { key: 'Z2' }, { key: 'Z3' }],
    [...wagTeam('Y', 'Platinum', 8), ...wagTeam('Z1', 'Platinum', 5), ...wagTeam('Z2', 'Platinum', 5), ...wagTeam('Z3', 'Platinum', 5)],
    [['Y', 'WAG:Platinum', ans({ day: 'thu' })], ['Z1', 'WAG:Platinum', ans()], ['Z2', 'WAG:Platinum', ans()], ['Z3', 'WAG:Platinum', ans()]],
  );
  const m = buildModel(input, s);
  const plan = emptyPlan(m);
  const at = (club: string, session: number) => { plan.assignments[m.lines.find((l) => l.clubKey === club)!.id].session = session; };
  at('Z1', 1); at('Z2', 2); at('Z3', 3); at('Y', 4);
  return { m, plan, y: m.lines.find((l) => l.clubKey === 'Y')!.id };
}

describe('status reasons', () => {
  it('says why each wanted session was not used', () => {
    const { m, plan, y } = swapScene();
    const st = lineStatus(m, plan, y);
    expect(st.kind).toBe('missed');
    expect(st.label).toBe('Missed day');
    expect(st.notes).toHaveLength(3);
    expect(st.notes?.[0]).toBe('Session 1 (Thu morning): Over the 10-routine cap on VT, UB, BB, FX');
    expect(statusCounts(m, plan)).toEqual({ met: 3, day: 0, missed: 1, bad: 0, none: 0 });
  });

  it('flags hand placements that break a rule and lines with no session', () => {
    const { m, plan, y } = swapScene();
    plan.assignments[y].session = 1;
    plan.assignments[y].manual = true;
    const st = allStatuses(m, plan).get(y)!;
    expect(st.kind).toBe('bad');
    expect(st.problems?.[0]).toMatch(/^Over the 10-routine cap/);
    plan.assignments[y].session = null;
    expect(allStatuses(m, plan).get(y)).toMatchObject({ kind: 'none', label: 'Not placed' });
  });
});

describe('swap pass', () => {
  it('moves a flexible team out of the way so a line that missed its day gets it', () => {
    const { m, plan, y } = swapScene();
    const out = swapPass(m, plan);
    expect(allStatuses(m, out).get(y)?.kind).toBe('met');
    expect(out.assignments[y].session).toBeLessThanOrEqual(3);
    expect(ruleBreaks(m, out)).toEqual([]);
    expect(statusCounts(m, out)).toEqual({ met: 4, day: 0, missed: 0, bad: 0, none: 0 });
    expect(planValue(m, out)).toBeGreaterThan(planValue(m, plan));
  });

  it('does not move hand-placed lines', () => {
    const { m, plan, y } = swapScene();
    m.lines.filter((l) => l.clubKey !== 'Y').forEach((l) => { plan.assignments[l.id].manual = true; });
    const out = swapPass(m, plan);
    expect(allStatuses(m, out).get(y)?.kind).toBe('missed');
  });
});

describe('local search', () => {
  it('finds the swap, never breaks a rule, and is repeatable for a seed and iteration count', () => {
    const { m, plan, y } = swapScene();
    const a = localSearch(m, plan, { seed: 7, iterations: 20000 });
    const b = localSearch(m, plan, { seed: 7, iterations: 20000 });
    expect(a.plan).toEqual(b.plan);
    expect(a.after).toBeGreaterThan(a.before);
    expect(a.after).toBe(planValue(m, a.plan));
    expect(ruleBreaks(m, a.plan)).toEqual([]);
    expect(allStatuses(m, a.plan).get(y)?.kind).toBe('met');
  });

  it('keeps hand placements and never returns a worse plan', () => {
    const { m, plan } = swapScene();
    const z1 = m.lines.find((l) => l.clubKey === 'Z1')!;
    plan.assignments[z1.id].manual = true;
    const r = localSearch(m, plan, { seed: 1, iterations: 5000 });
    expect(r.plan.assignments[z1.id].session).toBe(1);
    expect(r.after).toBeGreaterThanOrEqual(r.before);
  });

  it('the PRNG is seeded', () => {
    const a = mulberry32(5); const b = mulberry32(5);
    expect([a(), a(), a()]).toEqual([b(), b(), b()]);
  });
});

describe('assignAll', () => {
  it('keeps hand placements, clears automatic picks, and never breaks a hard rule', () => {
    const { m, plan } = swapScene();
    const z3 = m.lines.find((l) => l.clubKey === 'Z3')!;
    plan.assignments[z3.id] = { ...plan.assignments[z3.id], session: 3, manual: true };
    const out = assignAll(m, plan);
    expect(out.assignments[z3.id].session).toBe(3);
    expect(ruleBreaks(m, out)).toEqual([]);
    expect(Object.values(out.assignments).every((a) => a.session !== null)).toBe(true);
  });

  it('keeps a hand-placed level-group mix (the session keeps its group) and never makes one itself', () => {
    const input = scene([{ key: 'A' }, { key: 'B' }, { key: 'C' }], [...wagTeam('A', 'Sapphire', 2), ...wagTeam('B', 'Silver', 2), ...wagTeam('C', 'Sapphire', 2)],
      [['A', 'WAG:Sapphire', ans()], ['B', 'WAG:Silver', ans({ day: 'fri' })], ['C', 'WAG:Sapphire', ans({ day: 'fri' })]]);
    const m = buildModel(input, settings());
    const yellow: Record<number, string> = { 1: 'silver', 2: 'si', 3: 'si', 4: 'silver', 5: 'si', 6: 'silver' };
    const plan: SaPlan = { ...emptyPlan(m), groupTypes: { yellow } };
    const a = m.lines.find((l) => l.clubKey === 'A')!;
    plan.assignments[a.id] = { ...plan.assignments[a.id], session: 4, manual: true };
    const out = assignAll(m, plan);
    expect(out.assignments[a.id].session).toBe(4);
    expect(out.groupTypes.yellow[4]).toBe('silver');
    expect(ruleBreaks(m, out)).toEqual([]);
    const statuses = allStatuses(m, out);
    expect(statuses.get(a.id)?.warnings).toEqual(['Sapphire/Infinity placed by hand in Session 4, a Silver/Gold session']);
    m.lines.filter((l) => l.id !== a.id).forEach((l) => {
      const n = out.assignments[l.id].session!;
      expect(out.groupTypes.yellow[n]).toBe(l.groupId);
      expect(statuses.get(l.id)?.warnings).toBeUndefined();
    });
  });

  it('spreads UCG volunteers across sessions (a penalty per other volunteer line in the session, any gym)', () => {
    const input = scene(
      [{ key: 'A', notes: 'we bring a UCG volunteer' }, { key: 'B', notes: 'volunteer too' }],
      [{ person: 'a1', club: 'A', disc: 'MAG', level: 'Dev', apparatus: ['FX'] }, ...wagTeam('B', 'Platinum', 2)],
      [['A', 'MAG', ans()], ['B', 'WAG:Platinum', ans()]],
    );
    const sessionsOf = (spread: number) => {
      const s = settings();
      s.weights = { ...s.weights, volunteerSpread: spread };
      const m = buildModel(input, s);
      const out = assignAll(m, emptyPlan(m));
      return m.lines.map((l) => out.assignments[l.id].session);
    };
    const off = sessionsOf(0);
    const on = sessionsOf(25);
    expect(off[0]).toBe(off[1]);
    expect(on[0]).not.toBe(on[1]);
  });

  it('detects a volunteer from the notes and lets a hand tick override', () => {
    const input = scene([{ key: 'A', notes: 'UCG Volunteer' }, { key: 'B' }], [...wagTeam('A', 'Platinum', 1), ...wagTeam('B', 'Platinum', 1)], [['A', 'WAG:Platinum', ans()], ['B', 'WAG:Platinum', ans()]]);
    const m = buildModel(input, settings());
    const plan = emptyPlan(m);
    expect(m.lines.map((l) => plan.assignments[l.id].volunteer)).toEqual([true, false]);
    expect(emptyPlan(m, { detectVolunteers: false }).assignments[m.lines[0].id].volunteer).toBe(false);
  });
});

describe('synchro', () => {
  const tnt = (person: string, club: string) => ({ person, club, disc: 'TNT' as const, level: 'NF', apparatus: ['TR', 'SY'] });
  function pairScene() {
    const input = scene(
      [{ key: 'A' }, { key: 'B' }],
      [tnt('a1', 'A'), tnt('b1', 'B'), { person: 'b1', club: 'B', disc: 'WAG', level: 'Platinum', apparatus: ['VT'] }],
      [],
      [['a1|A', 'b1|B']],
    );
    const m = buildModel(input, settings());
    const plan = emptyPlan(m);
    const set = (club: string, gym: string, n: number) => { plan.assignments[m.lines.find((l) => l.clubKey === club && l.gymId === gym)!.id].session = n; };
    return { m, plan, set };
  }

  it('does SY in the shared T&T session when both partners are there', () => {
    const { m, plan, set } = pairScene();
    set('A', 'purple', 2); set('B', 'purple', 2);
    expect(synchroPlan(m, plan)).toEqual([{ a: 'a1|A', b: 'b1|B', sessionA: 2, sessionB: 2, session: 2, own: true }]);
  });

  it('moves SY to a session where both are free when the T&T sessions differ or a partner is busy', () => {
    const { m, plan, set } = pairScene();
    set('A', 'purple', 2); set('B', 'purple', 5);
    expect(synchroPlan(m, plan)[0]).toMatchObject({ session: 2, own: false });
    set('B', 'green', 2); // b1 also has WAG in session 2: SY goes to session 5, where a1 is free
    expect(synchroPlan(m, plan)[0]).toMatchObject({ session: 5, own: false });
  });

  it('has no session when the partners are never free together', () => {
    // two sessions only: a1 has T&T in 1 and WAG in 2, b1 has T&T in 2 and WAG in 1
    const s = settings();
    s.sessions = s.sessions.slice(0, 2);
    const input = scene(
      [{ key: 'A' }, { key: 'B' }],
      [tnt('a1', 'A'), { person: 'a1', club: 'A', disc: 'WAG', level: 'Platinum', apparatus: ['VT'] }, tnt('b1', 'B'), { person: 'b1', club: 'B', disc: 'WAG', level: 'Platinum', apparatus: ['VT'] }],
      [],
      [['a1|A', 'b1|B']],
    );
    const m = buildModel(input, s);
    const plan = emptyPlan(m);
    const set = (club: string, gym: string, n: number) => { plan.assignments[m.lines.find((l) => l.clubKey === club && l.gymId === gym)!.id].session = n; };
    set('A', 'purple', 1); set('A', 'green', 2); set('B', 'purple', 2); set('B', 'green', 1);
    expect(synchroPlan(m, plan)[0]).toMatchObject({ session: null, own: false });
  });
});

describe('compare', () => {
  it('scores prior picks with the same rules', () => {
    const { m, plan } = swapScene();
    const prior = { Y: { 'WAG:Platinum': 1 }, Z1: { 'WAG:Platinum': 1 }, Z2: { 'WAG:Platinum': 2 }, Z3: { 'WAG:Platinum': 3 } };
    const sc = scenarioFromPrior(m, plan, prior);
    expect(sc.counts.bad).toBe(2); // Y and Z1 both in session 1: over the cap
    expect(sc.why['Over a gym cap']).toBe(2);
    expect(sc.counts.met).toBe(2);
  });
});
