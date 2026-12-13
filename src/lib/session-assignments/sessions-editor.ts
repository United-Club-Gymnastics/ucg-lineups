// Written for ucg-lineups (not copied). Pure logic behind the Sessions editor on Sessions & gyms: add, remove, reorder, edit and
// per-gym time overrides. Session numbers are always 1..N in table order, and everything that stores a session NUMBER (line
// assignments, "can make" lists, level-group locks and patterns, the arrival table, reserved capacity, synchro picks) is
// re-pointed when the numbers change, so a reordered session keeps its lines and a removed one leaves none behind.
import type { SaDay, SaGym, SaPlan, SaReserved, SaSessionDef, SaSettings } from './types';

/** The slice of the doc the editor changes. */
export interface SessionsState { settings: SaSettings; plan: SaPlan; synchroPicks: Record<string, number> }

const DEFAULT_START = '07:30';

/** Old session number -> new number, or null when the session is gone. */
type Remap = (n: number) => number | null;

/** How many lines are assigned to session `n` (automatic or by hand). */
export function assignedCount(plan: SaPlan, n: number): number {
  return Object.values(plan.assignments).filter((a) => a.session === n).length;
}

/** Reserved-capacity rows that point at session `n`. */
export function reservedCount(settings: SaSettings, n: number): number {
  return settings.reserved.filter((r) => r.session === n).length;
}

function remapState(s: SessionsState, sessions: SaSessionDef[], remap: Remap): SessionsState {
  const count = sessions.length;
  const renumbered = sessions.map((x, i) => ({ ...x, number: i + 1 }));
  // Arrival table entries that pointed at a removed session now point at whatever sits in its place.
  const keep = (n: number) => remap(n) ?? Math.max(1, Math.min(n, count));
  const arrivalTable = Object.fromEntries(Object.entries(s.settings.arrivalTable).map(([k, v]) => [k, keep(v)])) as SaSettings['arrivalTable'];
  const reserved: SaReserved[] = s.settings.reserved.flatMap((r) => { const n = remap(r.session); return n === null ? [] : [{ ...r, session: n }]; });
  const mapKeys = <T,>(rec: Record<number, T> | undefined): Record<number, T> | undefined => {
    if (!rec) return rec;
    const out: Record<number, T> = {};
    Object.entries(rec).forEach(([k, v]) => { const n = remap(Number(k)); if (n !== null) out[n] = v; });
    return out;
  };
  const gyms: SaGym[] = s.settings.gyms.map((g) => (g.groupLocks ? { ...g, groupLocks: mapKeys(g.groupLocks) } : g));
  const assignments: SaPlan['assignments'] = {};
  Object.entries(s.plan.assignments).forEach(([id, a]) => {
    const n = a.session === null ? null : remap(a.session);
    let next = a;
    if (a.session !== null && n === null) next = { ...next, session: null, manual: false };
    else if (n !== a.session) next = { ...next, session: n };
    if (a.available) {
      const list = [...new Set(a.available.flatMap((x) => { const m = remap(x); return m === null ? [] : [m]; }))].sort((x, y) => x - y);
      next = { ...next, available: list };
    }
    assignments[id] = next;
  });
  const groupTypes: SaPlan['groupTypes'] = {};
  Object.entries(s.plan.groupTypes).forEach(([gym, rec]) => { groupTypes[gym] = mapKeys(rec) ?? {}; });
  const synchroPicks: Record<string, number> = {};
  Object.entries(s.synchroPicks).forEach(([k, v]) => { const n = remap(v); if (n !== null) synchroPicks[k] = n; });
  return {
    settings: { ...s.settings, sessions: renumbered, arrivalTable, reserved, gyms },
    plan: { assignments, groupTypes },
    synchroPicks,
  };
}

/** A new last session: same day and start as the one before it (edit them after). */
export function addSession(s: SessionsState): SessionsState {
  const last = s.settings.sessions[s.settings.sessions.length - 1];
  const next: SaSessionDef = { number: s.settings.sessions.length + 1, day: last?.day ?? 'thu', start: last?.start ?? DEFAULT_START };
  return { ...s, settings: { ...s.settings, sessions: [...s.settings.sessions, next] } };
}

/** Remove session `n` (the last one cannot be removed): lines assigned to it become unplaced and later sessions move up a number. */
export function removeSession(s: SessionsState, n: number): SessionsState {
  const sessions = s.settings.sessions;
  if (sessions.length <= 1 || !sessions.some((x) => x.number === n)) return s;
  return remapState(s, sessions.filter((x) => x.number !== n), (old) => (old === n ? null : old > n ? old - 1 : old));
}

/** Move session `n` one place up (-1) or down (+1). Its lines go with it. */
export function moveSession(s: SessionsState, n: number, dir: -1 | 1): SessionsState {
  const sessions = s.settings.sessions;
  const i = sessions.findIndex((x) => x.number === n);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= sessions.length) return s;
  const order = [...sessions];
  [order[i], order[j]] = [order[j], order[i]];
  return remapState(s, order, (old) => (old === sessions[i].number ? sessions[j].number : old === sessions[j].number ? sessions[i].number : old));
}

type SessionPatch = { day?: SaDay; start?: string; stretch?: string | undefined };

/** Change a session's day, start or open stretch (`stretch: undefined` clears it). */
export function updateSession(settings: SaSettings, n: number, patch: SessionPatch): SaSettings {
  return {
    ...settings,
    sessions: settings.sessions.map((x) => {
      if (x.number !== n) return x;
      const next: SaSessionDef = { ...x };
      if (patch.day !== undefined) next.day = patch.day;
      if (patch.start !== undefined) next.start = patch.start;
      if ('stretch' in patch) { if (patch.stretch) next.stretch = patch.stretch; else delete next.stretch; }
      return next;
    }),
  };
}

/** Set or clear (`value` undefined) one gym's own start or stretch in a session. An override with nothing left is removed. */
export function setGymTime(settings: SaSettings, n: number, gymId: string, field: 'start' | 'stretch', value: string | undefined): SaSettings {
  return {
    ...settings,
    sessions: settings.sessions.map((x) => {
      if (x.number !== n) return x;
      const cur = { ...(x.gymTimes?.[gymId] ?? {}) };
      if (value) cur[field] = value; else delete cur[field];
      const gymTimes = { ...(x.gymTimes ?? {}) };
      if (cur.start || cur.stretch) gymTimes[gymId] = cur; else delete gymTimes[gymId];
      const next: SaSessionDef = { ...x, gymTimes };
      if (Object.keys(gymTimes).length === 0) delete next.gymTimes;
      return next;
    }),
  };
}
