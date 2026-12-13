// Copied from ucg-platform@e62f98a5 supabase/functions/_shared/session-assignments/rules.ts — keep in sync by hand
// Shared with the publish-session-assignments edge function (Deno): keep this file pure (no DOM, no Node, no Deno, no import.meta).
// Hard rules and the mutable working state the engine runs on (spec §4 "rules.ts").
// The Work object keeps incremental per-gym/session/apparatus loads so legality checks stay cheap on ~500 lines.
import type { SaLine, SaModel, SaPlan, SaProblem } from './types';
import { detectVolunteer } from './lines';

export interface Work {
  m: SaModel;
  assigned: (number | null)[];
  manual: boolean[];
  avail: (number[] | null)[]; // hand-edited "can make" lists
  vol: boolean[];
  groupType: (string | null)[][]; // [gymIndex][session] -> level group running there (grouped gyms)
  load: number[][][]; // [gymIndex][session][apparatus index], placed lines only (reserved capacity is in m.reservedLoad)
  volCount: number[]; // volunteer lines per session
}

// ---------- group patterns (which level group runs in which session of a shared gym) ----------

export function groupedGymIndexes(m: SaModel): number[] {
  return m.settings.gyms.flatMap((g, i) => (g.groups && g.groups.length > 1 ? [i] : []));
}

// Every assignment of level groups to the gym's sessions that keeps the locks and gives each day at least one
// session of each group (when the day has room for that).
export function groupPatterns(m: SaModel, gymIndex: number): Record<number, string>[] {
  const gym = m.settings.gyms[gymIndex];
  const groups = gym.groups ?? [];
  const locks = gym.groupLocks ?? {};
  const free: number[] = [];
  for (let n = 1; n <= m.sessionCount; n++) if (!locks[n]) free.push(n);
  const total = groups.length ** free.length;
  const out: Record<number, string>[] = [];
  for (let code = 0; code < total; code++) {
    const pat: Record<number, string> = {};
    for (let n = 1; n <= m.sessionCount; n++) if (locks[n]) pat[n] = locks[n];
    let c = code;
    free.forEach((n) => { pat[n] = groups[c % groups.length].id; c = Math.floor(c / groups.length); });
    const days = [...new Set(m.sessionDay.slice(1))];
    const ok = days.every((d) => {
      const ns = Array.from({ length: m.sessionCount }, (_, i) => i + 1).filter((n) => m.sessionDay[n] === d);
      if (ns.length < groups.length) return true;
      return groups.every((g) => ns.some((n) => pat[n] === g.id));
    });
    if (ok) out.push(pat);
  }
  return out;
}

// ---------- plan <-> work ----------

export function emptyPlan(m: SaModel, opts: { detectVolunteers?: boolean } = {}): SaPlan {
  const assignments: SaPlan['assignments'] = {};
  m.lines.forEach((l) => {
    assignments[l.id] = { session: null, manual: false, volunteer: opts.detectVolunteers === false ? false : detectVolunteer(l.notes) };
  });
  return { assignments, groupTypes: {} };
}

export function createWork(m: SaModel, plan?: SaPlan): Work {
  const S = m.sessionCount;
  const gyms = m.settings.gyms;
  const w: Work = {
    m,
    assigned: m.lines.map(() => null),
    manual: m.lines.map(() => false),
    avail: m.lines.map(() => null),
    vol: m.lines.map(() => false),
    groupType: gyms.map(() => new Array<string | null>(S + 1).fill(null)),
    load: gyms.map((g) => Array.from({ length: S + 1 }, () => g.apparatus.map(() => 0))),
    volCount: new Array<number>(S + 1).fill(0),
  };
  // group types: the plan's, else the first valid pattern
  groupedGymIndexes(m).forEach((gi) => {
    const given = plan?.groupTypes[gyms[gi].id];
    const pat = given && Object.keys(given).length ? given : groupPatterns(m, gi)[0] ?? gyms[gi].groupLocks ?? {};
    for (let n = 1; n <= S; n++) w.groupType[gi][n] = pat[n] ?? gyms[gi].groupLocks?.[n] ?? gyms[gi].groups?.[0].id ?? null;
  });
  m.lines.forEach((l) => {
    const a = plan?.assignments[l.id];
    if (!a) return;
    w.manual[l.index] = a.manual;
    w.avail[l.index] = a.available ?? null;
    w.vol[l.index] = a.volunteer;
    if (a.session !== null && a.session >= 1 && a.session <= S) setSession(w, l.index, a.session);
  });
  return w;
}

export function toPlan(w: Work): SaPlan {
  const assignments: SaPlan['assignments'] = {};
  w.m.lines.forEach((l) => {
    const a: SaPlan['assignments'][string] = { session: w.assigned[l.index], manual: w.manual[l.index], volunteer: w.vol[l.index] };
    if (w.avail[l.index]) a.available = [...(w.avail[l.index] as number[])];
    assignments[l.id] = a;
  });
  const groupTypes: SaPlan['groupTypes'] = {};
  groupedGymIndexes(w.m).forEach((gi) => {
    const rec: Record<number, string> = {};
    for (let n = 1; n <= w.m.sessionCount; n++) rec[n] = w.groupType[gi][n] as string;
    groupTypes[w.m.settings.gyms[gi].id] = rec;
  });
  return { assignments, groupTypes };
}

export function setSession(w: Work, i: number, n: number | null): void {
  const cur = w.assigned[i];
  const l = w.m.lines[i];
  if (cur !== null) {
    const arr = w.load[l.gymIndex][cur];
    for (let a = 0; a < arr.length; a++) arr[a] -= l.countVec[a];
    if (w.vol[i]) w.volCount[cur]--;
  }
  w.assigned[i] = n;
  if (n !== null) {
    const arr = w.load[l.gymIndex][n];
    for (let a = 0; a < arr.length; a++) arr[a] += l.countVec[a];
    if (w.vol[i]) w.volCount[n]++;
  }
}

export function setVolunteer(w: Work, i: number, v: boolean): void {
  const cur = w.assigned[i];
  if (cur !== null && w.vol[i] !== v) w.volCount[cur] += v ? 1 : -1;
  w.vol[i] = v;
}

// ---------- day / time / availability ----------

export const dayOkAt = (w: Work, i: number, n: number): boolean => {
  const a = w.m.lines[i].answers;
  return !a || !a.day || a.day === 'none' || a.day === w.m.sessionDay[n];
};
export const timeOkAt = (w: Work, i: number, n: number): boolean => {
  const a = w.m.lines[i].answers;
  return !a || !a.time || a.time === 'none' || a.time === w.m.sessionTod[n];
};

export function availOf(w: Work, i: number): number[] {
  const o = w.avail[i];
  if (o) return o;
  const out: number[] = [];
  for (let n = w.m.earliest[i]; n <= w.m.sessionCount; n++) out.push(n);
  return out;
}

export const typeOk = (w: Work, i: number, n: number): boolean => {
  const l = w.m.lines[i];
  return l.groupId === null || w.groupType[l.gymIndex][n] === l.groupId;
};

// A hand-placed line may sit in a session of the other level group of its gym (Silver in a Sapphire/Infinity session,
// or the reverse): Publish allows it with a warning (Julia 2026-11-02). The engine never places a line there itself,
// and a session that holds such a line keeps its level group.
export const handMixAt = (w: Work, i: number, n: number): boolean => w.manual[i] && w.assigned[i] === n && !typeOk(w, i, n);

/** The warning for a hand-placed line in another level group's session, else null. */
export function groupMixWarning(w: Work, i: number): string | null {
  const n = w.assigned[i];
  if (n === null || !handMixAt(w, i, n)) return null;
  const l = w.m.lines[i];
  const gym = w.m.settings.gyms[l.gymIndex];
  const name = (id: string | null) => gym.groups?.find((g) => g.id === id)?.name ?? 'another level group';
  return `${name(l.groupId)} placed by hand in Session ${n}, a ${name(w.groupType[l.gymIndex][n])} session`;
}

export function capAt(w: Work, l: SaLine, n: number): number {
  const gt = w.groupType[l.gymIndex][n];
  const caps = w.m.capByGroup[l.gymIndex];
  return gt !== null && gt in caps ? caps[gt] : caps[''];
}

// ---------- hard rules ----------

// Quick boolean version used in the hot loops. The line's own load (if placed) is excluded.
export function isLegalAt(w: Work, i: number, n: number): boolean {
  const m = w.m;
  const l = m.lines[i];
  const o = w.avail[i];
  if (o ? !o.includes(n) : n < m.earliest[i]) return false;
  if (!typeOk(w, i, n) && !handMixAt(w, i, n)) return false;
  const cap = capAt(w, l, n);
  const load = w.load[l.gymIndex][n];
  const res = m.reservedLoad[l.gymIndex][n];
  const own = w.assigned[i] === n;
  for (let a = 0; a < l.countVec.length; a++) {
    const c = l.countVec[a];
    if (c > 0 && load[a] - (own ? c : 0) + res[a] + c > cap) return false;
  }
  for (const j of l.conflicts) if (w.assigned[j] === n) return false;
  return true;
}

export function problemsAt(w: Work, i: number, n: number): SaProblem[] {
  const m = w.m;
  const l = m.lines[i];
  const out: SaProblem[] = [];
  const o = w.avail[i];
  if (o ? !o.includes(n) : n < m.earliest[i]) {
    out.push(!o && l.answers ? { kind: 'arrival', text: 'Before they arrive' } : { kind: 'unavailable', text: 'Not one of their available sessions' });
  }
  const gym = m.settings.gyms[l.gymIndex];
  if (!typeOk(w, i, n) && !handMixAt(w, i, n)) {
    const running = gym.groups?.find((g) => g.id === w.groupType[l.gymIndex][n])?.name ?? 'another level group';
    out.push({ kind: 'group', text: `Session ${n} is a ${running} session` });
  }
  const cap = capAt(w, l, n);
  const load = w.load[l.gymIndex][n];
  const res = m.reservedLoad[l.gymIndex][n];
  const own = w.assigned[i] === n;
  const over = gym.apparatus.filter((_, a) => l.countVec[a] > 0 && load[a] - (own ? l.countVec[a] : 0) + res[a] + l.countVec[a] > cap);
  if (over.length) out.push({ kind: 'cap', text: `Over the ${cap}-routine cap on ${over.join(', ')}` });
  const clash = l.conflicts.filter((j) => w.assigned[j] === n);
  // the other parts of a split T&T line are in `conflicts` too (never one session), but they share no athletes: say what it really is
  const isPart = (j: number) => !!l.split && m.lines[j].split?.key === l.split.key;
  const parts = clash.filter(isPart);
  const shared = clash.filter((j) => !isPart(j));
  if (parts.length) out.push({ kind: 'shared', text: `${l.club}'s other part (${parts.map((j) => `part ${m.lines[j].split?.part}`).join(', ')}) is in this session` });
  if (shared.length) out.push({ kind: 'shared', text: 'Shares athletes with ' + shared.map((j) => `${m.lines[j].label} · Session ${n}`).join('; ') });
  return out;
}

// Everything the plan breaks right now (hand placements can break rules; the engine never does).
export function ruleBreaks(m: SaModel, plan: SaPlan): { lineId: string; problems: SaProblem[] }[] {
  const w = createWork(m, plan);
  const out: { lineId: string; problems: SaProblem[] }[] = [];
  m.lines.forEach((l) => {
    const n = w.assigned[l.index];
    if (n === null) return;
    const p = problemsAt(w, l.index, n);
    if (p.length) out.push({ lineId: l.id, problems: p });
  });
  return out;
}

export function fullestApparatus(w: Work, gymIndex: number, n: number): number {
  const load = w.load[gymIndex][n];
  const res = w.m.reservedLoad[gymIndex][n];
  let max = 0;
  for (let a = 0; a < load.length; a++) if (load[a] + res[a] > max) max = load[a] + res[a];
  return max;
}
