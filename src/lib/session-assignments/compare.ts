// Copied from ucg-platform@e62f98a5 src/lib/session-assignments/compare.ts — keep in sync by hand
// Scores any set of picks (for example a previous year's real assignments) with the same rules (spec §4 "compare.ts").
import { classify } from './assign';
import { createWork, problemsAt, setSession } from './rules';
import type { SaModel, SaPlan, SaStatusKind } from './types';

// club key -> 'WAG:<levelId>' | 'MAG:<levelId>' | 'TNT' -> session number
export type SaPriorAssignments = Record<string, Record<string, number>>;

export interface SaScenario {
  counts: Record<SaStatusKind, number>;
  why: Record<string, number>; // hard-rule breaks by kind
}

export function priorKey(discipline: string, levelId: string): string {
  return discipline === 'TNT' ? 'TNT' : `${discipline}:${levelId}`;
}

// The sessions the line's athletes actually had in the prior data, sorted.
export function priorSessions(m: SaModel, prior: SaPriorAssignments): Record<string, number[]> {
  const out: Record<string, number[]> = {};
  m.lines.forEach((l) => {
    const set = new Set<number>();
    l.athletes.forEach((a) => { const v = prior[l.clubKey]?.[priorKey(a.discipline, a.levelId)]; if (v) set.add(v); });
    out[l.id] = [...set].sort((x, y) => x - y);
  });
  return out;
}

const WHY_LABEL: Record<string, string> = {
  arrival: 'Before they arrive',
  unavailable: 'Not one of their available sessions',
  cap: 'Over a gym cap',
  shared: 'Athletes in two places at once',
  group: 'Wrong level group session (2027 rule)',
};

export function scenario(m: SaModel, plan: SaPlan, pick: (lineId: string) => number | null): SaScenario {
  const w = createWork(m, plan);
  m.lines.forEach((l) => setSession(w, l.index, pick(l.id)));
  const counts: SaScenario['counts'] = { met: 0, day: 0, missed: 0, bad: 0, none: 0 };
  const why: Record<string, number> = {};
  m.lines.forEach((l) => {
    const k = classify(w, l.index);
    counts[k]++;
    if (k === 'bad') problemsAt(w, l.index, w.assigned[l.index] as number).forEach((p) => { const label = WHY_LABEL[p.kind]; why[label] = (why[label] ?? 0) + 1; });
  });
  return { counts, why };
}

// Scores a prior year's real sessions (first session when a line had several).
export function scenarioFromPrior(m: SaModel, plan: SaPlan, prior: SaPriorAssignments): SaScenario {
  const sessions = priorSessions(m, prior);
  return scenario(m, plan, (id) => sessions[id][0] ?? null);
}
