// Copied from ucg-platform@e62f98a5 src/lib/session-assignments/assign.ts — keep in sync by hand
// The assignment engine (spec §4 "assign.ts"): greedy pass, level-group pattern search, swap pass, plus a seeded
// simulated-annealing local search. Plain functions over a Work object so Phase 2 can run them in a Web Worker.
import {
  availOf, createWork, dayOkAt, fullestApparatus, groupPatterns, groupedGymIndexes, isLegalAt, setSession, timeOkAt, toPlan,
  typeOk, type Work,
} from './rules';
import { synchroFromAssigned } from './synchro';
import type { SaModel, SaPlan, SaStatusKind } from './types';



// ---------- value of a plan ----------

function penOf(w: Work, i: number): number {
  const wt = w.m.settings.weights;
  const g = w.m.lines[i].grouping;
  return g === 'separate' ? wt.separatePenalty : g === 'day' ? wt.dayPenalty : wt.nonePenalty;
}

// What one ordered pair of same-club lines in the same session contributes to the plan value. Each unordered pair is
// counted from both sides, so an other-gym pair costs half the penalty per side: one full penalty per pair, the same
// as the greedy score. (The prototype charged the full penalty per side, which made separating two teams outweigh
// the day request even for clubs that chose "day first".)
function pairVal(w: Work, i: number, j: number): number {
  const wt = w.m.settings.weights;
  return w.m.lines[i].gymIndex === w.m.lines[j].gymIndex ? wt.sameGymPlanValue : -penOf(w, i) / 2;
}

// Everything the plan value says about line i (its own day/time, its club pairs, its volunteer overlap).
function lineValue(w: Work, i: number): number {
  const wt = w.m.settings.weights;
  const n = w.assigned[i];
  if (n === null) return wt.unplaced;
  let v = (dayOkAt(w, i, n) ? wt.dayPoints : 0) + (timeOkAt(w, i, n) ? wt.timePoints : 0);
  for (const j of w.m.lines[i].clubLines) if (w.assigned[j] === n) v += pairVal(w, i, j) + pairVal(w, j, i);
  if (w.vol[i]) v -= wt.volunteerSpread * (w.volCount[n] - 1);
  return v;
}

// The part of a pair's contribution that both lineValue(i) and lineValue(j) include.
function sharedValue(w: Work, i: number, j: number): number {
  const n = w.assigned[i];
  if (n === null || n !== w.assigned[j]) return 0;
  let v = 0;
  if (w.m.lines[i].clubLines.includes(j)) v += pairVal(w, i, j) + pairVal(w, j, i);
  if (w.vol[i] && w.vol[j]) v -= w.m.settings.weights.volunteerSpread;
  return v;
}

// The value of everything that touches the given lines; the difference before/after a move is the plan value change.
function partial(w: Work, set: number[]): number {
  let v = 0;
  for (const i of set) v += lineValue(w, i);
  for (let a = 0; a < set.length; a++) for (let b = a + 1; b < set.length; b++) v -= sharedValue(w, set[a], set[b]);
  return v;
}

export function planValueOfWork(w: Work): number {
  const wt = w.m.settings.weights;
  let g = 0;
  w.m.lines.forEach((l) => {
    const n = w.assigned[l.index];
    if (n === null) { g += wt.unplaced; return; }
    if (dayOkAt(w, l.index, n)) g += wt.dayPoints;
    if (timeOkAt(w, l.index, n)) g += wt.timePoints;
    for (const j of l.clubLines) if (w.assigned[j] === n) g += pairVal(w, l.index, j);
  });
  for (let n = 1; n <= w.m.sessionCount; n++) g -= wt.volunteerSpread * ((w.volCount[n] * (w.volCount[n] - 1)) / 2);
  return g;
}

export function planValue(m: SaModel, plan: SaPlan): number {
  return planValueOfWork(createWork(m, plan));
}

const legalNow = (w: Work, i: number): boolean => w.assigned[i] === null || isLegalAt(w, i, w.assigned[i] as number);

// ---------- greedy pass ----------

function score(w: Work, i: number, n: number): number {
  const m = w.m;
  const wt = m.settings.weights;
  const l = m.lines[i];
  let sc = 0;
  if (dayOkAt(w, i, n)) sc += wt.dayPoints;
  if (timeOkAt(w, i, n)) sc += wt.timePoints;
  const pen = penOf(w, i);
  for (const j of l.clubLines) if (w.assigned[j] === n) sc += m.lines[j].gymIndex === l.gymIndex ? wt.sameGymBonus : -pen;
  sc -= fullestApparatus(w, l.gymIndex, n) * wt.loadFactor;
  if (w.vol[i]) sc -= wt.volunteerSpread * (w.volCount[n] - (w.assigned[i] === n ? 1 : 0));
  return sc;
}

// Most-constrained line first (fewest legal sessions, then latest arrival), best-scoring legal session.
export function greedy(w: Work): void {
  const m = w.m;
  const S = m.sessionCount;
  const stuck = m.lines.map(() => false);
  for (let guard = 0; guard < m.lines.length * 2 + 10; guard++) {
    let pick = -1;
    let pickOpts: number[] = [];
    for (let i = 0; i < m.lines.length; i++) {
      if (w.assigned[i] !== null || stuck[i]) continue;
      const o: number[] = [];
      for (let n = 1; n <= S; n++) if (isLegalAt(w, i, n)) o.push(n);
      if (pick < 0 || o.length < pickOpts.length || (o.length === pickOpts.length && m.earliest[i] > m.earliest[pick])) { pick = i; pickOpts = o; }
    }
    if (pick < 0) break;
    if (!pickOpts.length) { stuck[pick] = true; continue; }
    let best = pickOpts[0];
    let bestSc = score(w, pick, best);
    for (let k = 1; k < pickOpts.length; k++) {
      const sc = score(w, pick, pickOpts[k]);
      if (sc > bestSc) { best = pickOpts[k]; bestSc = sc; }
    }
    setSession(w, pick, best);
    w.manual[pick] = false;
  }
}

// ---------- swap pass (Julia 2026-11-01: "is there no one to swap them with?") ----------

// Give each line that missed its day or time a session that fits it, moving one or two other lines out of the way
// when a cap, shared athletes or its own club block it. A change is kept only when the whole plan gets better.
export function improve(w: Work): void {
  const m = w.m;
  for (let round = 0; round < 4; round++) {
    let changed = false;
    const todo = m.lines.filter((l) => !w.manual[l.index] && (w.assigned[l.index] === null || !dayOkAt(w, l.index, w.assigned[l.index] as number) || !timeOkAt(w, l.index, w.assigned[l.index] as number)));
    for (const line of todo) {
      const i = line.index;
      const old = w.assigned[i];
      const targets = availOf(w, i)
        .filter((n) => n !== old && typeOk(w, i, n) && dayOkAt(w, i, n))
        .sort((x, y) => Number(timeOkAt(w, i, y)) - Number(timeOkAt(w, i, x)));
      let done = false;
      const baseline = (set: number[]) => {
        const cur = w.assigned[i];
        setSession(w, i, old);
        const v = partial(w, set);
        setSession(w, i, cur);
        return v;
      };
      for (const n of targets) {
        setSession(w, i, n);
        if (legalNow(w, i) && partial(w, [i]) - baseline([i]) > 0) { done = true; break; }
        // Julia's swap: teams in that session with flexible requests (they keep their day and time elsewhere) and no
        // clash with their own club's other levels move out of the way.
        const blockers = new Set<number>();
        m.lines.forEach((x) => { if (x.gymIndex === line.gymIndex && w.assigned[x.index] === n) blockers.add(x.index); });
        line.conflicts.forEach((j) => { if (w.assigned[j] === n) blockers.add(j); });
        line.clubLines.forEach((j) => { if (w.assigned[j] === n && m.lines[j].gymIndex !== line.gymIndex) blockers.add(j); });
        const movers = [...blockers].filter((j) => j !== i && !w.manual[j]);
        const movesFor = (j: number) => availOf(w, j).filter((k) => k !== n && typeOk(w, j, k) && dayOkAt(w, j, k) >= dayOkAt(w, j, n) && timeOkAt(w, j, k) >= timeOkAt(w, j, n));
        const opts = movers.map((j) => [j, movesFor(j)] as const).filter(([, ks]) => ks.length);
        const tryMoves = (moves: [number, number][]): boolean => {
          const set = [i, ...moves.map(([j]) => j)];
          const before = baseline(set);
          const prev = moves.map(([j]) => w.assigned[j]);
          moves.forEach(([j, k]) => setSession(w, j, k));
          if (set.every((x) => legalNow(w, x)) && partial(w, set) - before > 0) return true;
          moves.forEach(([j], idx) => setSession(w, j, prev[idx]));
          return false;
        };
        outer: for (let a = 0; a < opts.length; a++) {
          for (const k of opts[a][1]) if (tryMoves([[opts[a][0], k]])) { done = true; break outer; }
          for (let b = a + 1; b < opts.length; b++) {
            for (const k of opts[a][1]) for (const k2 of opts[b][1]) if (tryMoves([[opts[a][0], k], [opts[b][0], k2]])) { done = true; break outer; }
          }
        }
        if (done) break;
      }
      if (done) changed = true; else setSession(w, i, old);
    }
    if (!changed) break;
  }
}

// ---------- classification (fast; status.ts adds the reasons) ----------

export function classify(w: Work, i: number): SaStatusKind {
  const n = w.assigned[i];
  if (n === null) return 'none';
  if (!isLegalAt(w, i, n)) return 'bad';
  const dayOk = dayOkAt(w, i, n);
  if (dayOk && timeOkAt(w, i, n)) return 'met';
  return dayOk ? 'day' : 'missed';
}

const FIT: Record<SaStatusKind, number> = { met: 3, day: 2, missed: 0, bad: -100, none: -100 };

function fitScore(w: Work): number {
  let t = 0;
  for (let i = 0; i < w.m.lines.length; i++) t += FIT[classify(w, i)];
  return t - synchroFromAssigned(w.m, w.assigned).filter((p) => p.session === null).length * 20;
}

// ---------- assign everything ----------

export interface AssignOptions {
  keepAutomatic?: boolean; // keep earlier automatic picks too (default: only hand placements stay)
}

function restore(w: Work, assigned: (number | null)[]): void {
  for (let i = 0; i < assigned.length; i++) if (w.assigned[i] !== assigned[i]) setSession(w, i, assigned[i]);
}

// Which level group runs in which session of a shared gym (Yellow): try every pattern that keeps the locks and gives
// each day at least one of each group, run the greedy pass for each, keep the pattern that meets the most requests.
export function assignAll(m: SaModel, plan: SaPlan, opts: AssignOptions = {}): SaPlan {
  const w = createWork(m, plan);
  if (!opts.keepAutomatic) m.lines.forEach((l) => { if (!w.manual[l.index] && w.assigned[l.index] !== null) setSession(w, l.index, null); });
  const start = w.assigned.slice();
  const gis = groupedGymIndexes(m);
  const hasPattern = m.settings.gyms.map((g) => Object.keys(plan.groupTypes[g.id] ?? {}).length > 0);
  const perGym = gis.map((gi) => groupPatterns(m, gi).filter((pat) =>
    // A hand-placed line pins its session's level group: the session keeps the group it has now (so a hand-placed
    // mix stays a mix and is never "fixed" by flipping the session), or, before any pattern is chosen, takes the
    // line's own group.
    !m.lines.some((l) => {
      const n = start[l.index];
      if (l.gymIndex !== gi || !w.manual[l.index] || n === null || l.groupId === null) return false;
      const pinned = hasPattern[gi] ? w.groupType[gi][n] : l.groupId;
      return pat[n] !== pinned;
    })));
  let combos: Record<number, string>[][] = [[]];
  perGym.forEach((pats) => { combos = combos.flatMap((c) => pats.map((p) => [...c, p])); });
  if (perGym.some((p) => !p.length)) combos = [];
  let best: { sc: number; combo: Record<number, string>[]; picks: (number | null)[] } | null = null;
  for (const combo of combos) {
    restore(w, start);
    gis.forEach((gi, k) => { for (let n = 1; n <= m.sessionCount; n++) w.groupType[gi][n] = combo[k][n]; });
    greedy(w);
    const sc = fitScore(w);
    if (!best || sc > best.sc) best = { sc, combo, picks: w.assigned.slice() };
  }
  if (!best) { restore(w, start); greedy(w); return toPlan(w); }
  restore(w, start);
  gis.forEach((gi, k) => { for (let n = 1; n <= m.sessionCount; n++) w.groupType[gi][n] = (best as NonNullable<typeof best>).combo[k][n]; });
  restore(w, best.picks);
  improve(w);
  return toPlan(w);
}

// Swap pass on its own (the "Assign" button calls assignAll; tests and the UI can also call this on a hand-edited plan).
export function swapPass(m: SaModel, plan: SaPlan): SaPlan {
  const w = createWork(m, plan);
  improve(w);
  return toPlan(w);
}

// ---------- local search (seeded simulated annealing) ----------

export function mulberry32(seed: number): () => number {
  let a = seed | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface LocalSearchOptions {
  seed: number;
  iterations?: number; // deterministic: same seed + iterations = same plan
  timeMs?: number; // wall-clock budget instead (not repeatable)
  startTemp?: number;
  endTemp?: number;
}

export interface LocalSearchResult {
  plan: SaPlan;
  before: number;
  after: number;
  iterations: number;
}

// Moves one line to another legal session, or swaps two lines' sessions; hard rules are never broken, and the best
// plan seen is what comes back, so the result is never worse than the start.
export function localSearch(m: SaModel, plan: SaPlan, opts: LocalSearchOptions): LocalSearchResult {
  const w = createWork(m, plan);
  const rnd = mulberry32(opts.seed);
  const movable = m.lines.filter((l) => !w.manual[l.index]).map((l) => l.index);
  const before = planValueOfWork(w);
  if (!movable.length) return { plan: toPlan(w), before, after: before, iterations: 0 };
  const total = opts.iterations ?? (opts.timeMs ? Infinity : 100000);
  const t0 = opts.startTemp ?? 40;
  const t1 = opts.endTemp ?? 1;
  const deadline = opts.timeMs ? Date.now() + opts.timeMs : Infinity;
  let value = before;
  let best = before;
  let bestAssigned = w.assigned.slice();
  let frac = 0;
  let it = 0;
  const apply = (moves: [number, number | null][]): number | null => {
    const set = moves.map(([i]) => i);
    const prev = moves.map(([i]) => w.assigned[i]);
    const b = partial(w, set);
    moves.forEach(([i, n]) => setSession(w, i, n));
    if (!set.every((i) => legalNow(w, i))) { moves.forEach(([i], k) => setSession(w, i, prev[k])); return null; }
    return partial(w, set) - b;
  };
  for (; it < total; it++) {
    if (opts.timeMs && (it & 255) === 0) {
      const now = Date.now();
      if (now >= deadline) break;
      frac = 1 - (deadline - now) / opts.timeMs;
    } else if (!opts.timeMs) frac = it / total;
    const temp = t0 * Math.pow(t1 / t0, frac);
    const i = movable[Math.floor(rnd() * movable.length)];
    const cur = w.assigned[i];
    let moves: [number, number | null][];
    if (rnd() < 0.5) {
      const av = availOf(w, i);
      const n = av[Math.floor(rnd() * av.length)];
      if (n === undefined || n === cur) continue;
      moves = [[i, n]];
    } else {
      const j = movable[Math.floor(rnd() * movable.length)];
      const cj = w.assigned[j];
      if (j === i || cj === null || cur === cj) continue;
      moves = [[i, cj], [j, cur]];
    }
    const prev = moves.map(([x]) => w.assigned[x]);
    const delta = apply(moves);
    if (delta === null) continue;
    if (delta >= 0 || rnd() < Math.exp(delta / temp)) {
      value += delta;
      if (value > best + 1e-9) { best = value; bestAssigned = w.assigned.slice(); }
    } else moves.forEach(([x], k) => setSession(w, x, prev[k]));
  }
  restore(w, bestAssigned);
  return { plan: toPlan(w), before, after: planValueOfWork(w), iterations: it };
}
