// Copied from ucg-platform@e62f98a5 src/lib/session-assignments/engine.fixture.test.ts — keep in sync by hand
// The engine on the anonymised 2026 fixture (scripts/sa-anonymise-fixture.mjs). Prototype result on the real data,
// for reference: 464 met / 14 missed day / 1 not placed of 479 lines.
import { describe, expect, it } from 'vitest';
import { loadFixture2026 } from '../../../src/lib/session-assignments/__fixtures__/load';
import { assignAll, localSearch, planValue } from '../../../src/lib/session-assignments/assign';
import { scenarioFromPrior } from '../../../src/lib/session-assignments/compare';
import { defaultSettings } from '../../../src/lib/session-assignments/defaults';
import { buildModel } from '../../../src/lib/session-assignments/lines';
import { emptyPlan, ruleBreaks } from '../../../src/lib/session-assignments/rules';
import { statusCounts } from '../../../src/lib/session-assignments/status';
import { synchroPlan } from '../../../src/lib/session-assignments/synchro';
import type { SaModel, SaPlan, SaSettings } from '../../../src/lib/session-assignments/types';

const fx = loadFixture2026();
const run = (settings: SaSettings = defaultSettings()) => {
  const m = buildModel(fx.input, settings);
  const t = Date.now();
  const plan = assignAll(m, emptyPlan(m));
  return { m, plan, ms: Date.now() - t };
};
const volunteersPerSession = (m: SaModel, plan: SaPlan) => {
  const c = new Array<number>(m.sessionCount).fill(0);
  m.lines.forEach((l) => { const a = plan.assignments[l.id]; if (a.volunteer && a.session) c[a.session - 1]++; });
  return c;
};

describe('anonymised 2026 fixture', () => {
  it('goes through the adapter with nothing unmapped and no real names', () => {
    expect(fx.unmapped).toEqual([]);
    expect(fx.input.pairs).toHaveLength(115);
    expect(fx.input.clubs.filter((c) => !c.independent).every((c) => /^Club \d{3}$/.test(c.name))).toBe(true);
    expect(fx.input.athletes.every((a) => /^Athlete \d{4}$/.test(a.name))).toBe(true);
    expect(fx.input.clubs.every((c) => c.email === null || /@example\.test$/.test(c.email))).toBe(true);
    expect(buildModel(fx.input, defaultSettings()).lines.length).toBeGreaterThan(470);
  });

  it('greedy + patterns + swaps: no hard-rule breaks, close to the prototype, fast', () => {
    const { m, plan, ms } = run();
    const counts = statusCounts(m, plan);
    console.log(`greedy+patterns+swap: ${m.lines.length} lines`, counts, `${ms} ms`);
    expect(ruleBreaks(m, plan)).toEqual([]);
    expect(counts.bad).toBe(0);
    expect(counts.met).toBeGreaterThanOrEqual(455);
    expect(counts.none).toBeLessThanOrEqual(2);
    expect(counts.met + counts.day + counts.missed + counts.none).toBe(m.lines.length);
    expect(ms).toBeLessThan(10000);
  });

  it('is deterministic', () => {
    expect(run().plan).toEqual(run().plan);
  });

  it('places every synchro pair', () => {
    const { m, plan } = run();
    const res = synchroPlan(m, plan);
    expect(res).toHaveLength(115);
    expect(res.filter((p) => p.session === null)).toEqual([]);
  });

  it('counts reserved GymACT capacity against the Orange cap in Session 6', () => {
    const { m, plan } = run();
    const orange = m.settings.gyms.findIndex((g) => g.id === 'orange');
    const sum = new Array<number>(6).fill(0);
    m.lines.forEach((l) => {
      if (l.gymId !== 'orange' || plan.assignments[l.id].session !== 6) return;
      l.countVec.forEach((c, a) => { sum[a] += c; });
    });
    sum.forEach((v) => expect(v + 10).toBeLessThanOrEqual(75));
    expect(m.reservedLoad[orange][6]).toEqual([10, 10, 10, 10, 10, 10]);
  });

  it('volunteer spread lowers the busiest session versus weight 0', () => {
    const base = defaultSettings();
    const off = { ...base, weights: { ...base.weights, volunteerSpread: 0 } };
    const a = run(base); const b = run(off);
    const va = volunteersPerSession(a.m, a.plan); const vb = volunteersPerSession(b.m, b.plan);
    console.log('volunteer lines per session: spread 25 ->', va.join(','), '| weight 0 ->', vb.join(','));
    expect(va.reduce((x, y) => x + y)).toBeGreaterThan(20); // the fixture has volunteer notes
    expect(Math.max(...va)).toBeLessThan(Math.max(...vb));
    expect(va.reduce((s, x) => s + x * x, 0)).toBeLessThan(vb.reduce((s, x) => s + x * x, 0));
  });

  it('local search: never breaks a rule, never lowers the plan value, is repeatable', () => {
    const { m, plan } = run();
    const t = Date.now();
    const r1 = localSearch(m, plan, { seed: 1, iterations: 400000 });
    const ms = Date.now() - t;
    const r2 = localSearch(m, plan, { seed: 1, iterations: 400000 });
    const counts = statusCounts(m, r1.plan);
    console.log('with local search (seed 1, 400k iterations):', counts, `${ms} ms`, 'value', r1.before, '->', r1.after);
    expect(r1.plan).toEqual(r2.plan);
    expect(ruleBreaks(m, r1.plan)).toEqual([]);
    expect(r1.after).toBeGreaterThan(r1.before);
    expect(r1.after).toBe(planValue(m, r1.plan));
    expect(counts.met).toBeGreaterThanOrEqual(455);
    expect(counts.none).toBeLessThanOrEqual(2);
    expect(localSearch(m, plan, { seed: 2, iterations: 50000 }).plan).not.toEqual(localSearch(m, plan, { seed: 3, iterations: 50000 }).plan);
  });

  it('scores 2026 real sessions with the same rules (many break 2027 rules)', () => {
    const { m, plan } = run();
    const sc = scenarioFromPrior(m, plan, fx.prior);
    expect(Object.values(sc.counts).reduce((x, y) => x + y)).toBe(m.lines.length);
    expect(sc.counts.bad).toBeGreaterThan(0);
  });
});
