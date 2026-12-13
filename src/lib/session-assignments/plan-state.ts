// Copied from ucg-platform@e62f98a5 src/lib/session-assignments/plan-state.ts — keep in sync by hand
// Pure state logic behind the Session assignments tab: the document the tab edits, its mapping to/from the stored plan
// row, the reducers for hand edits, re-upload carry-over, filters and gym-load bands. No React, no Supabase.
import { priorSessions, type SaPriorAssignments } from './compare';
import { defaultSettings } from './defaults';
import { parseStoredPlan, type StoredPlanParts } from './stored-plan';
import { canonicalJson } from './publish';
import { buildModel, lineSplitKey } from './lines';
import { createWork, emptyPlan } from './rules';
import type { SurveyField } from './scoreflippers';
import type { SaHostState, SaInput, SaModel, SaPlan, SaSettings, SaStatus, SaStatusKind } from './types';

export type SaSource = 'scoreflippers' | 'platform';

/** Everything the tab edits. `input` is null until a file set has been uploaded. */
export interface SaDoc {
  source: SaSource;
  input: SaInput | null;
  settings: SaSettings;
  levelMap: Record<string, string>; // admin-confirmed ScoreFlippers level codes
  questionMap: Record<string, SurveyField>; // admin-confirmed survey question text
  prior: SaPriorAssignments | null; // previous year's real sessions (comparison)
  priorName: string | null;
  plan: SaPlan;
  synchroPicks: Record<string, number>; // `${a}|${b}` -> hand-set synchro session
}

export function emptyDoc(settings: SaSettings = defaultSettings()): SaDoc {
  return { source: 'scoreflippers', input: null, settings, levelMap: {}, questionMap: {}, prior: null, priorName: null, plan: { assignments: {}, groupTypes: {} }, synchroPicks: {} };
}

export { pairKey } from './synchro';

// ---------- stored row <-> doc (spec §5: input / settings / assignments jsonb) ----------

export type { StoredPlanParts } from './stored-plan';

/** The stored row's parts as a doc. Anything missing or malformed falls back to the defaults (shared parse: `parseStoredPlan`). */
export function docFromStored(row: StoredPlanParts | null, fallbackSettings: SaSettings): SaDoc {
  if (!row) return emptyDoc(fallbackSettings);
  const p = parseStoredPlan(row, fallbackSettings);
  return {
    source: p.source, input: p.input, settings: p.settings, levelMap: p.levelMap,
    questionMap: p.questionMap as Record<string, SurveyField>,
    prior: p.prior as SaPriorAssignments | null, priorName: p.priorName, plan: p.plan, synchroPicks: p.synchroPicks,
  };
}

/** The doc to show after loading a stored plan, with the event's sessions laid over its settings, plus the "last saved" refs to
 *  compare edits against. The refs are taken as the plan is STORED, not as shown: when the overlay changes the sessions, or the stored
 *  settings are missing/malformed, the refs' settings entry is a placeholder, so the overlay counts as a settings edit that autosaves.
 *  (Otherwise the server would keep stale or default sessions, and Publish would read the wrong days and times.) A plan with no
 *  stored row yet is not "edited" by opening it. */
export function loadWithOverlay(row: StoredPlanParts | null, fallback: SaSettings, overlay: (s: SaSettings) => SaSettings): { doc: SaDoc; refs: SavedRefs } {
  const raw = docFromStored(row, fallback);
  const doc: SaDoc = { ...raw, settings: overlay(raw.settings) };
  const refs = refsOf(doc);
  if (!row) return { doc, refs };
  const stale = parseStoredPlan(row, fallback).settingsFallback || canonicalJson(raw.settings.sessions) !== canonicalJson(doc.settings.sessions);
  if (!stale) return { doc, refs };
  return { doc, refs: { ...refs, settings: [{ ...raw.settings }, ...refs.settings.slice(1)] as SavedRefs['settings'] } };
}

export function settingsPayload(d: SaDoc): Record<string, unknown> {
  return { ...d.settings, levelMap: d.levelMap, questionMap: d.questionMap, prior: d.prior, priorName: d.priorName };
}
export function assignmentsPayload(d: SaDoc): Record<string, unknown> {
  return { lines: d.plan.assignments, groupTypes: d.plan.groupTypes, synchro: d.synchroPicks };
}

/** What was last written (or loaded), by reference: a reducer returns a new object only for what it changed, so a
 *  reference comparison finds the changed parts without deep-comparing the ~300 KB input. */
export interface SavedRefs {
  source: SaSource;
  input: SaInput | null;
  settings: [SaSettings, SaDoc['levelMap'], SaDoc['questionMap'], SaDoc['prior'], SaDoc['priorName']];
  assignments: [SaPlan, SaDoc['synchroPicks']];
}
export function refsOf(d: SaDoc): SavedRefs {
  return { source: d.source, input: d.input, settings: [d.settings, d.levelMap, d.questionMap, d.prior, d.priorName], assignments: [d.plan, d.synchroPicks] };
}
const sameRefs = (a: readonly unknown[], b: readonly unknown[]): boolean => a.length === b.length && a.every((x, i) => x === b[i]);

export interface SaPatch { source?: SaSource; input?: Record<string, unknown>; settings?: Record<string, unknown>; assignments?: Record<string, unknown> }

/** The partial patch for the save RPC: only the parts that changed since `saved`. `input` (the big one) is sent only
 *  when it changed; the first save of a plan always carries `source` and `input`. Empty object = nothing to save. */
export function buildPatch(d: SaDoc, saved: SavedRefs | null): SaPatch {
  const patch: SaPatch = {};
  if (!saved) {
    patch.source = d.source;
    patch.input = (d.input ?? {}) as unknown as Record<string, unknown>;
    patch.settings = settingsPayload(d);
    patch.assignments = assignmentsPayload(d);
    return patch;
  }
  if (saved.input !== d.input) {
    patch.input = (d.input ?? {}) as unknown as Record<string, unknown>;
    // changing the source of an existing plan needs the input in the same patch (server rule)
  }
  if (saved.source !== d.source) { patch.source = d.source; patch.input = (d.input ?? {}) as unknown as Record<string, unknown>; }
  if (!sameRefs(saved.settings, refsOf(d).settings)) patch.settings = settingsPayload(d);
  if (!sameRefs(saved.assignments, refsOf(d).assignments)) patch.assignments = assignmentsPayload(d);
  return patch;
}
/** The patch that CREATES the plan row: whatever changed, plus source, input and settings always. A row that never got its
 *  settings (a plan created by an upload, before any settings edit) would read as `{}` on the server, which refuses to publish. */
export function ensureCreateParts(patch: SaPatch, d: SaDoc): SaPatch {
  return {
    ...patch,
    source: d.source,
    input: patch.input ?? ((d.input ?? {}) as unknown as Record<string, unknown>),
    settings: patch.settings ?? settingsPayload(d),
  };
}
export const isEmptyPatch = (p: SaPatch): boolean => Object.keys(p).length === 0;

// ---------- hand edits (pure reducers over the plan) ----------

type Assignments = SaPlan['assignments'];
const withLine = (plan: SaPlan, id: string, fn: (a: Assignments[string]) => Assignments[string]): SaPlan => {
  const cur = plan.assignments[id] ?? { session: null, manual: false, volunteer: false };
  return { ...plan, assignments: { ...plan.assignments, [id]: fn(cur) } };
};

/** Pick a session for a line by hand: it becomes hand-set (the engine keeps it). Choosing nothing releases the line. */
export function setLineSession(plan: SaPlan, id: string, session: number | null): SaPlan {
  return withLine(plan, id, (a) => ({ ...a, session, manual: session !== null }));
}

export function defaultAvailable(m: SaModel, lineIndex: number): number[] {
  const out: number[] = [];
  for (let n = m.earliest[lineIndex]; n <= m.sessionCount; n++) out.push(n);
  return out;
}
const sameList = (a: number[], b: number[]) => a.length === b.length && a.every((x, i) => x === b[i]);

/** Tick or untick one session a line can make. Back to the default list = no edit. */
export function toggleAvailable(plan: SaPlan, m: SaModel, id: string, n: number): SaPlan {
  const i = m.lineIndex.get(id);
  if (i === undefined) return plan;
  return withLine(plan, id, (a) => {
    const def = defaultAvailable(m, i);
    const cur = new Set(a.available ?? def);
    if (cur.has(n)) cur.delete(n); else cur.add(n);
    const list = [...cur].sort((x, y) => x - y);
    const { available: _drop, ...rest } = a; // eslint-disable-line @typescript-eslint/no-unused-vars
    return sameList(list, def) ? rest : { ...rest, available: list };
  });
}
export function resetAvailable(plan: SaPlan, id: string): SaPlan {
  return withLine(plan, id, (a) => { const { available: _drop, ...rest } = a; return rest; }); // eslint-disable-line @typescript-eslint/no-unused-vars
}
export function setVolunteer(plan: SaPlan, id: string, volunteer: boolean): SaPlan {
  return withLine(plan, id, (a) => ({ ...a, volunteer }));
}

/** Drop every automatic pick; hand placements stay. */
export function clearAutomatic(plan: SaPlan): SaPlan {
  const assignments: Assignments = {};
  Object.entries(plan.assignments).forEach(([id, a]) => { assignments[id] = a.manual ? a : { ...a, session: null }; });
  return { ...plan, assignments };
}

/** "Start from comparison": every line that isn't hand-set takes the session it had in the previous year (the first, when
 *  it had several), or none. The picks stay automatic (not yellow). */
export function startFromComparison(plan: SaPlan, m: SaModel, prior: SaPriorAssignments): SaPlan {
  const sessions = priorSessions(m, prior);
  const assignments: Assignments = { ...plan.assignments };
  m.lines.forEach((l) => {
    const cur = assignments[l.id] ?? { session: null, manual: false, volunteer: false };
    if (cur.manual) return;
    const n = sessions[l.id][0] ?? null;
    assignments[l.id] = { ...cur, session: n && n <= m.sessionCount ? n : null };
  });
  return { ...plan, assignments };
}

/** Locking a level group to a session (Sessions & gyms): `null` = the tool picks. Keeps the gym's pattern consistent
 *  with the new locks so nothing keeps showing the old group. */
export function setGroupLock(settings: SaSettings, plan: SaPlan, gymId: string, session: number, groupId: string | null): { settings: SaSettings; plan: SaPlan } {
  const gyms = settings.gyms.map((g) => {
    if (g.id !== gymId) return g;
    const locks = { ...(g.groupLocks ?? {}) };
    if (groupId) locks[session] = groupId; else delete locks[session];
    return { ...g, groupLocks: locks };
  });
  const pattern = plan.groupTypes[gymId];
  const nextPlan = pattern && groupId ? { ...plan, groupTypes: { ...plan.groupTypes, [gymId]: { ...pattern, [session]: groupId } } } : plan;
  return { settings: { ...settings, gyms }, plan: nextPlan };
}

// ---------- split a club's T&T line by athlete (SaSettings.lineSplits) ----------

/** Every part of the line's club x gym T&T line as the model sees it (part 1 first), as personKey lists (stored junk like unknown keys is dropped). */
function currentParts(m: SaModel, l: SaModel['lines'][number]): { key: string; baseId: string; parts: string[][] } {
  const key = l.split?.key ?? lineSplitKey(l.clubKey, l.gymId);
  const parts = m.lines.filter((x) => x.clubKey === l.clubKey && (l.split ? x.split?.key === l.split.key : x.id === l.id)).sort((x, y) => (x.split?.part ?? 1) - (y.split?.part ?? 1));
  return { key, baseId: l.split?.baseId ?? l.id, parts: parts.map((x) => x.personKeys) };
}

function withLineSplits(settings: SaSettings, key: string, lists: string[][]): SaSettings {
  const rest = { ...(settings.lineSplits ?? {}) };
  delete rest[key];
  const next = lists.length ? { ...rest, [key]: lists } : rest;
  const { lineSplits: _drop, ...others } = settings; // eslint-disable-line @typescript-eslint/no-unused-vars
  return Object.keys(next).length ? { ...others, lineSplits: next } : others;
}

/** Move `personKeys` of one part of a club's T&T line to another existing part (`target` = its number) or to a NEW last part. Moving to a new part
 *  must leave at least one athlete behind; moving to an existing part may take them all, and the emptied part disappears: later parts renumber and
 *  their saved assignments shift down with them (a part's id is `<id>` for part 1, `<id>~k` after). A new part has no session until Assign the rest
 *  or a hand pick. */
export function moveAthletesToPart(d: SaDoc, m: SaModel, lineId: string, personKeys: string[], target: number | 'new'): SaDoc {
  const l = m.lines[m.lineIndex.get(lineId) ?? -1];
  if (!l || l.discipline !== 'TNT' || l.independent) return d;
  const { key, baseId, parts } = currentParts(m, l);
  const s = (l.split?.part ?? 1) - 1;
  const ask = new Set(personKeys);
  const moving = parts[s].filter((k) => ask.has(k));
  if (moving.length === 0) return d;
  const next = parts.map((keys) => [...keys]);
  const gone = new Set(moving);
  next[s] = next[s].filter((k) => !gone.has(k));
  if (target === 'new') {
    if (next[s].length === 0) return d;
    next.push(moving);
  } else {
    const t = target - 1;
    if (!Number.isInteger(t) || t < 0 || t >= parts.length || t === s) return d;
    next[t] = [...next[t], ...moving];
  }
  const idOf = (k: number) => (k === 1 ? baseId : `${baseId}~${k}`);
  const assignments = { ...d.plan.assignments };
  if (next[s].length === 0) {
    const removed = s + 1;
    next.splice(s, 1);
    for (let j = removed; j <= parts.length; j++) {
      const from = assignments[idOf(j + 1)];
      if (from) assignments[idOf(j)] = from; else delete assignments[idOf(j)];
    }
  }
  if (target === 'new') delete assignments[idOf(next.length)]; // a new part starts unplaced
  return { ...d, settings: withLineSplits(d.settings, key, next.slice(1)), plan: { ...d.plan, assignments } };
}

/** Move `personKeys` of a line into a NEW part (the Split… button on an unsplit line). */
export function splitPart(d: SaDoc, m: SaModel, lineId: string, personKeys: string[]): SaDoc {
  return moveAthletesToPart(d, m, lineId, personKeys, 'new');
}

/** Return a whole part's athletes to part 1; later parts shift down. */
export function mergePartBack(d: SaDoc, m: SaModel, lineId: string): SaDoc {
  const l = m.lines[m.lineIndex.get(lineId) ?? -1];
  if (!l?.split || l.split.part < 2) return d;
  return moveAthletesToPart(d, m, lineId, l.personKeys, 1);
}

// ---------- rebuild after an upload: carry hand edits by line identity ----------

export interface LostEdit { id: string; label: string; what: string[] }

/** "club | gym | levels" as a readable label for a line id that no longer exists (ids are `club|gym|levels[|discipline]`). */
export function lineIdLabel(id: string): string {
  const [club, gym, levels] = id.replace(/#\d+$/, '').split('|');
  return `${club ?? id}${gym ? ` (${gym})` : ''}${levels ? ` ${levels.split('+').join(', ')}` : ''}`;
}

/** The plan for a freshly built model, starting from the old plan: lines whose id still exists keep their session,
 *  hand placement, available-session edits and volunteer tick; the group patterns stay. Lines that had hand edits but no
 *  longer exist are listed (spec §3.1: the upload report lists them). */
export function carryOver(model: SaModel, old: SaPlan): { plan: SaPlan; lost: LostEdit[] } {
  const fresh = emptyPlan(model);
  const assignments: Assignments = {};
  model.lines.forEach((l) => {
    const o = old.assignments[l.id];
    const base = fresh.assignments[l.id];
    if (!o) { assignments[l.id] = base; return; }
    const kept = { ...base, session: o.session !== null && o.session >= 1 && o.session <= model.sessionCount ? o.session : null, manual: o.manual && o.session !== null, volunteer: o.volunteer, ...(o.host ? { host: true as const } : {}) };
    assignments[l.id] = o.available ? { ...kept, available: o.available.filter((n) => n >= 1 && n <= model.sessionCount) } : kept;
  });
  const lost: LostEdit[] = [];
  Object.entries(old.assignments).forEach(([id, a]) => {
    if (model.lineIndex.has(id)) return;
    // the old volunteer tick can't be compared with a detected value any more: only an actual tick counts
    if (!(a.manual || a.available || a.volunteer)) return;
    const what = [a.manual ? 'its hand-picked session' : '', a.available ? 'its edited "can make" sessions' : '', a.volunteer ? 'its volunteer tick' : ''].filter(Boolean);
    lost.push({ id, label: lineIdLabel(id), what });
  });
  return { plan: { assignments, groupTypes: old.groupTypes }, lost };
}
/** Lays the host's hand placements (`input.platform.host`) over a carried plan: each host-placed line becomes hand-set + `host` (the host wins over an
 *  admin's pick; the volunteer tick and "can make" edits stay), each host-placed synchro pair takes the host's session, a split line with no session
 *  takes the one its Publish-placed athletes agree on, and a line that was host-placed but no longer is loses the flag and its hand-set mark
 *  and returns to the session of the last Publish (`host.ledgerSession`, else unplaced). */
export function applyHostState(plan: SaPlan, synchroPicks: Record<string, number>, host: SaHostState, prevHost?: SaHostState | null): { plan: SaPlan; synchroPicks: Record<string, number> } {
  const assignments: Assignments = { ...plan.assignments };
  Object.entries(assignments).forEach(([id, a]) => {
    if (a.host && !(id in host.manual)) {
      // The host moved it away from a Publish placement and back (or cleared it): it is Publish's again, in the session Publish gave it.
      const { host: _drop, ...rest } = a; // eslint-disable-line @typescript-eslint/no-unused-vars
      assignments[id] = { ...rest, manual: false, session: host.ledgerSession?.[id] ?? null };
    }
  });
  Object.entries(host.manual).forEach(([id, session]) => {
    const cur = assignments[id] ?? { session: null, manual: false, volunteer: false };
    assignments[id] = { ...cur, session, manual: true, host: true };
  });
  Object.entries(host.keep).forEach(([id, session]) => {
    const cur = assignments[id];
    if (cur && cur.session === null && !(id in host.manual)) assignments[id] = { ...cur, session };
  });
  // A synchro pick the PREVIOUS read took from the host, whose pair the host has since un-moved, goes (unless an admin changed it meanwhile).
  const picks = { ...synchroPicks };
  Object.entries(prevHost?.synchro ?? {}).forEach(([k, n]) => { if (!(k in host.synchro) && picks[k] === n) delete picks[k]; });
  return { plan: { ...plan, assignments }, synchroPicks: { ...picks, ...host.synchro } };
}

/** Rebuild after new input or settings: the model, plus the carried plan. */
export function rebuild(d: SaDoc): { model: SaModel | null; error: string | null } {
  if (!d.input) return { model: null, error: null };
  try { return { model: buildModel(d.input, d.settings), error: null }; } catch (e) { return { model: null, error: e instanceof Error ? e.message : 'Could not build the plan.' }; }
}

// ---------- filters ----------

export type SaStatusFilter = 'all' | 'met' | 'day' | 'missed' | 'problem' | 'moved';
export const STATUS_FILTER_LABELS: Record<SaStatusFilter, string> = {
  all: 'All statuses', met: 'Met request', day: 'Day only', missed: 'Missed day', problem: 'Not placed or breaking a rule', moved: 'Different from comparison',
};

export interface FilterArgs {
  model: SaModel;
  plan: SaPlan;
  statuses: Map<string, SaStatus>;
  priorSess: Record<string, number[]> | null;
  gym: string; // 'all' or a gym id
  status: SaStatusFilter;
  query: string;
  /** 'all', 'none' (not placed) or a session number; omitted = 'all'. */
  session?: 'all' | 'none' | number;
}

/** Placed in a session the comparison file didn't use (needs a loaded comparison). */
export function differsFromPrior(plan: SaPlan, priorSess: Record<string, number[]> | null, lineId: string): boolean {
  const n = plan.assignments[lineId]?.session ?? null;
  const p = priorSess?.[lineId];
  return n !== null && !!p && p.length > 0 && !p.includes(n);
}

export function matchesStatus(kind: SaStatusKind, filter: SaStatusFilter): boolean {
  return filter === 'all' || filter === kind || (filter === 'problem' && (kind === 'none' || kind === 'bad'));
}

export function filterLines(a: FilterArgs): number[] {
  const q = a.query.trim().toLowerCase();
  const out: number[] = [];
  a.model.lines.forEach((l) => {
    if (a.gym !== 'all' && l.gymId !== a.gym) return;
    const sess = a.plan.assignments[l.id]?.session ?? null;
    if (a.session === 'none' ? sess !== null : a.session !== undefined && a.session !== 'all' && sess !== a.session) return;
    const st = a.statuses.get(l.id);
    if (a.status === 'moved') { if (!differsFromPrior(a.plan, a.priorSess, l.id)) return; }
    else if (st && !matchesStatus(st.kind, a.status)) return;
    if (q && !`${l.club} ${l.label} ${l.notes}`.toLowerCase().includes(q)) return;
    out.push(l.index);
  });
  return out;
}

export function filterCounts(model: SaModel, plan: SaPlan, statuses: Map<string, SaStatus>, priorSess: Record<string, number[]> | null): Record<SaStatusFilter, number> {
  const c: Record<SaStatusFilter, number> = { all: model.lines.length, met: 0, day: 0, missed: 0, problem: 0, moved: 0 };
  model.lines.forEach((l) => {
    const k = statuses.get(l.id)?.kind;
    if (k === 'met') c.met++; else if (k === 'day') c.day++; else if (k === 'missed') c.missed++; else if (k === 'none' || k === 'bad') c.problem++;
    if (differsFromPrior(plan, priorSess, l.id)) c.moved++;
  });
  return c;
}

// ---------- gym load (green < 90%, amber >= 90%, red over) ----------

export type LoadBand = 'empty' | 'ok' | 'warn' | 'over';
export function loadBand(load: number, cap: number): LoadBand {
  if (load <= 0) return 'empty';
  if (load > cap) return 'over';
  return load >= cap * 0.9 ? 'warn' : 'ok';
}

export interface GymLoadCell { apparatus: string; load: number; reserved: number; cap: number; band: LoadBand }
export interface GymLoadRow { session: number; groupId: string | null; groupName: string | null; cap: number; cells: GymLoadCell[]; lines: number }
export interface GymLoad { gymId: string; name: string; colour: string; rows: GymLoadRow[] }

/** Routines per gym x session x apparatus against the cap that applies there (the level group's cap in a grouped gym).
 *  Reserved capacity (GymACT) counts in the load. */
export function gymLoad(m: SaModel, plan: SaPlan): GymLoad[] {
  const w = createWork(m, plan);
  return m.settings.gyms.map((g, gi) => ({
    gymId: g.id, name: g.name, colour: g.colour,
    rows: Array.from({ length: m.sessionCount }, (_, k) => {
      const n = k + 1;
      const gt = w.groupType[gi][n];
      const caps = m.capByGroup[gi];
      const cap = gt !== null && gt in caps ? caps[gt] : caps[''];
      return {
        session: n, groupId: gt, groupName: gt ? g.groups?.find((x) => x.id === gt)?.name ?? null : null, cap,
        lines: m.lines.filter((l) => l.gymIndex === gi && w.assigned[l.index] === n).length,
        cells: g.apparatus.map((ap, ai) => {
          const reserved = m.reservedLoad[gi][n][ai];
          const load = w.load[gi][n][ai] + reserved;
          return { apparatus: ap, load, reserved, cap, band: loadBand(load, cap) };
        }),
      };
    }),
  }));
}

/** The plan with an entry for every line of the model (a new line starts unplaced, volunteer detected from its notes).
 *  Returns the same object when nothing is missing, so it is safe in a `useMemo`. */
export function fillMissing(model: SaModel, plan: SaPlan): SaPlan {
  if (model.lines.every((l) => plan.assignments[l.id])) return plan;
  const base = emptyPlan(model);
  const assignments: Assignments = {};
  model.lines.forEach((l) => { assignments[l.id] = plan.assignments[l.id] ?? base.assignments[l.id]; });
  return { ...plan, assignments };
}

export { reservedIssues } from './publish';
export type { ReservedIssue } from './publish';

/** The Assignments tab's filters + search; held by the tab container so they survive a sub-tab switch. */
export interface SaAssignFilters { gym: string; status: SaStatusFilter; session: 'all' | 'none' | number; query: string }
export const DEFAULT_ASSIGN_FILTERS: SaAssignFilters = { gym: 'all', status: 'all', session: 'all', query: '' };
