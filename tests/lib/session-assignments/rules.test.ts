// Copied from ucg-platform@e62f98a5 src/lib/session-assignments/rules.test.ts — keep in sync by hand
import { describe, expect, it } from 'vitest';
import { defaultSettings } from '../../../src/lib/session-assignments/defaults';
import { buildModel } from '../../../src/lib/session-assignments/lines';
import { createWork, emptyPlan, groupMixWarning, groupPatterns, problemsAt, ruleBreaks } from '../../../src/lib/session-assignments/rules';
import { ans, scene, settings, wagTeam } from '../../../src/lib/session-assignments/test-helpers';
import type { SaModel, SaPlan } from '../../../src/lib/session-assignments/types';

const place = (m: SaModel, plan: SaPlan, club: string, gym: string, session: number, manual = true) => {
  const l = m.lines.find((x) => x.clubKey === club && x.gymId === gym);
  if (!l) throw new Error(`no line ${club} ${gym}`);
  plan.assignments[l.id] = { ...plan.assignments[l.id], session, manual };
  return l;
};

describe('hard rules', () => {
  it('never a session that starts before the team arrives', () => {
    const input = scene([{ key: 'A' }], wagTeam('A', 'Platinum', 3), [['A', 'WAG:Platinum', ans({ arrival: 'wednesday-after-8pm' })]]);
    const m = buildModel(input, settings());
    const w = createWork(m, emptyPlan(m));
    expect(problemsAt(w, 0, 1).map((p) => p.kind)).toContain('arrival');
    expect(problemsAt(w, 0, 2)).toEqual([]);
    expect(problemsAt(w, 0, 1)[0].text).toBe('Before they arrive');
  });

  it('uses the plan arrival table, and a hand-edited available list replaces it', () => {
    const input = scene([{ key: 'A' }], wagTeam('A', 'Platinum', 3), [['A', 'WAG:Platinum', ans({ arrival: 'sometime-thursday' })]]);
    const m = buildModel(input, settings());
    expect(m.earliest[0]).toBe(4);
    const plan = emptyPlan(m);
    plan.assignments[m.lines[0].id].available = [2, 3];
    const w = createWork(m, plan);
    expect(problemsAt(w, 0, 2)).toEqual([]);
    expect(problemsAt(w, 0, 5)[0].kind).toBe('unavailable');
  });

  it('a Yellow level group only runs in sessions of its own group type (Session 3 is Sapphire/Infinity)', () => {
    const input = scene([{ key: 'A' }], [...wagTeam('A', 'Silver', 3), ...wagTeam('A', 'Sapphire', 3)], [['A', 'WAG:Silver', ans()], ['A', 'WAG:Sapphire', ans()]]);
    const m = buildModel(input, settings());
    const silver = m.lines.find((l) => l.groupId === 'silver');
    const si = m.lines.find((l) => l.groupId === 'si');
    expect(silver && si).toBeTruthy();
    const w = createWork(m, emptyPlan(m));
    expect(problemsAt(w, silver!.index, 3).map((p) => p.kind)).toContain('group');
    expect(problemsAt(w, silver!.index, 3)[0].text).toBe('Session 3 is a Sapphire/Infinity session');
    expect(problemsAt(w, si!.index, 3)).toEqual([]);
    // patterns keep the lock and give each day one of each group
    const pats = groupPatterns(m, m.settings.gyms.findIndex((g) => g.id === 'yellow'));
    expect(pats.length).toBeGreaterThan(0);
    pats.forEach((p) => {
      expect(p[3]).toBe('si');
      (['thu', 'fri'] as const).forEach((d) => {
        const ns = [1, 2, 3, 4, 5, 6].filter((n) => m.sessionDay[n] === d);
        expect(ns.some((n) => p[n] === 'silver')).toBe(true);
        expect(ns.some((n) => p[n] === 'si')).toBe(true);
      });
    });
  });

  it('a hand-placed line may sit in the other level group\'s session: a warning, not a rule break; the engine never does it', () => {
    const input = scene([{ key: 'A' }, { key: 'B' }], [...wagTeam('A', 'Sapphire', 2), ...wagTeam('B', 'Silver', 2)], [['A', 'WAG:Sapphire', ans()], ['B', 'WAG:Silver', ans()]]);
    const m = buildModel(input, settings());
    const plan: SaPlan = { ...emptyPlan(m), groupTypes: { yellow: { 1: 'silver', 2: 'si', 3: 'si', 4: 'silver', 5: 'si', 6: 'silver' } } };
    const si = place(m, plan, 'A', 'yellow', 4, false);
    expect(ruleBreaks(m, plan)[0].problems[0].kind).toBe('group'); // placed by the engine (not by hand): still a break
    place(m, plan, 'A', 'yellow', 4); // by hand, into a Silver session
    const silver = place(m, plan, 'B', 'yellow', 3); // and the reverse
    expect(ruleBreaks(m, plan)).toEqual([]);
    const w = createWork(m, plan);
    expect(groupMixWarning(w, si.index)).toBe('Sapphire/Infinity placed by hand in Session 4, a Silver/Gold session');
    expect(groupMixWarning(w, silver.index)).toBe('Silver/Gold placed by hand in Session 3, a Sapphire/Infinity session');
    expect(problemsAt(w, si.index, 6).map((p) => p.kind)).toContain('group'); // any other Silver session still breaks the rule
  });

  it('counts the Sapphire/Infinity cap of 80, separate from the Silver sessions', () => {
    const input = scene([{ key: 'A' }, { key: 'B' }], [...wagTeam('A', 'Sapphire', 50), ...wagTeam('B', 'Infinity', 40)], [['A', 'WAG:Sapphire', ans()], ['B', 'WAG:Infinity', ans()]]);
    const m = buildModel(input, settings());
    const plan = emptyPlan(m);
    const a = place(m, plan, 'A', 'yellow', 3);
    const w0 = createWork(m, plan);
    const b = m.lines.find((l) => l.clubKey === 'B')!;
    expect(problemsAt(w0, b.index, 3).map((p) => p.text)).toEqual(['Over the 80-routine cap on VT, UB, BB, FX']); // 50 + 40 > 80
    expect(a.counts.VT).toBe(50);
  });

  it('cap includes reserved capacity (GymACT: 10 on every MAG apparatus in Orange Session 6)', () => {
    const mag = (n: number) => Array.from({ length: n }, (_, i) => ({ person: `m${i}`, club: 'A', disc: 'MAG' as const, level: 'Dev', apparatus: ['FX', 'PH', 'SR', 'VT', 'PB', 'HB'] }));
    const input = scene([{ key: 'A' }], mag(70), [['A', 'MAG', ans()]]);
    const withReserved = buildModel(input, defaultSettings());
    const without = buildModel(input, settings());
    const p = (m: SaModel, n: number) => problemsAt(createWork(m, emptyPlan(m)), 0, n);
    expect(p(withReserved, 6).map((x) => x.text)).toEqual(['Over the 75-routine cap on FX, PH, SR, VT, PB, HB']); // 70 + 10 reserved > 75
    expect(p(withReserved, 5)).toEqual([]);
    expect(p(without, 6)).toEqual([]);
    expect(withReserved.reservedLoad[0][6]).toEqual([10, 10, 10, 10, 10, 10]);
  });

  it('falls back to the 2026 caps by gym colour when a cap is unset (Orange 75, Green 92, Red and Yellow 85)', () => {
    const m = buildModel(scene([], []), settings());
    expect(m.capByGroup.map((c) => c[''])).toEqual([75, 92, 85, 85, 60]);
  });

  it('an athlete is never in two sessions at once', () => {
    const wag = wagTeam('A', 'Platinum', 2);
    const mag = [{ person: wag[0].person, club: 'A', disc: 'MAG' as const, level: 'Dev', apparatus: ['FX'] }];
    const m = buildModel(scene([{ key: 'A' }], [...wag, ...mag], [['A', 'WAG:Platinum', ans()], ['A', 'MAG', ans()]]), settings());
    const plan = emptyPlan(m);
    const wl = place(m, plan, 'A', 'green', 2);
    place(m, plan, 'A', 'orange', 2);
    const breaks = ruleBreaks(m, plan);
    expect(breaks).toHaveLength(2);
    expect(breaks[0].problems[0].kind).toBe('shared');
    expect(m.lines.find((l) => l.gymId === 'orange')!.conflicts).toEqual([wl.index]);
    place(m, plan, 'A', 'orange', 3);
    expect(ruleBreaks(m, plan)).toEqual([]);
  });

  it('NAIGC Alumni teams may share a session with each other, but a shared athlete still may not', () => {
    const club = 'NAIGC Alumni';
    const wag = wagTeam(club, 'Platinum', 2);
    const mag = [{ person: 'other', club, disc: 'MAG' as const, level: 'Dev', apparatus: ['FX'] }];
    const keepApart: [string, string, ReturnType<typeof ans>][] = [[club, 'WAG:Platinum', ans()], [club, 'MAG', ans()]];
    const m = buildModel(scene([{ key: club, grouping: 'separate' }], [...wag, ...mag], keepApart), settings());
    expect(m.lines.map((l) => l.clubLines)).toEqual([[], []]);
    const normal = buildModel(scene([{ key: 'A', grouping: 'separate' }], [...wagTeam('A', 'Platinum', 2), { ...mag[0], club: 'A' }], [['A', 'WAG:Platinum', ans()], ['A', 'MAG', ans()]]), settings());
    expect(normal.lines.every((l) => l.clubLines.length === 1)).toBe(true);

    const shared = buildModel(scene([{ key: club }], [...wag, { ...mag[0], person: wag[0].person }], keepApart), settings());
    const plan = emptyPlan(shared);
    place(shared, plan, club, 'green', 2);
    place(shared, plan, club, 'orange', 2);
    expect(ruleBreaks(shared, plan)[0].problems[0].kind).toBe('shared');
  });
});
