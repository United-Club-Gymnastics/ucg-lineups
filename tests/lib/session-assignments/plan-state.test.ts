// Copied from ucg-platform@e62f98a5 src/lib/session-assignments/plan-state.test.ts — keep in sync by hand
import { describe, expect, it } from 'vitest';
import { loadFixture2026 } from '../../../src/lib/session-assignments/__fixtures__/load';
import { assignAll } from '../../../src/lib/session-assignments/assign';
import { defaultSettings } from '../../../src/lib/session-assignments/defaults';
import { buildModel } from '../../../src/lib/session-assignments/lines';
import {
  assignmentsPayload, buildPatch, ensureCreateParts, fillMissing, loadWithOverlay, reservedIssues, carryOver, clearAutomatic, docFromStored, emptyDoc, filterCounts, filterLines, gymLoad, isEmptyPatch,
  lineIdLabel, loadBand, refsOf, resetAvailable, setGroupLock, setLineSession, setVolunteer, settingsPayload, startFromComparison, toggleAvailable,
  type SaDoc,
} from '../../../src/lib/session-assignments/plan-state';
import { priorSessions } from '../../../src/lib/session-assignments/compare';
import { emptyPlan } from '../../../src/lib/session-assignments/rules';
import { allStatuses } from '../../../src/lib/session-assignments/status';
import { ans, scene, settings, wagTeam } from '../../../src/lib/session-assignments/test-helpers';

const small = () => {
  const input = scene(
    [{ key: 'A' }, { key: 'B' }],
    [...wagTeam('A', 'Platinum', 3), ...wagTeam('B', 'Platinum', 2), ...wagTeam('B', 'Diamond', 2)],
    [['A', 'WAG:Platinum', ans({ day: 'fri' })], ['B', 'WAG:Platinum', ans()], ['B', 'WAG:Diamond', ans()]],
  );
  const m = buildModel(input, settings());
  return { input, m, plan: emptyPlan(m) };
};

describe('hand-edit reducers', () => {
  it('a picked session is hand-set; releasing it clears the flag', () => {
    const { m, plan } = small();
    const id = m.lines[0].id;
    const p1 = setLineSession(plan, id, 4);
    expect(p1.assignments[id]).toMatchObject({ session: 4, manual: true });
    expect(setLineSession(p1, id, null).assignments[id]).toMatchObject({ session: null, manual: false });
    expect(plan.assignments[id].session).toBeNull(); // input untouched
  });
  it('toggling "can make" stores an edit only when it differs from the default, and Reset clears it', () => {
    const { m, plan } = small();
    const id = m.lines[0].id;
    const p1 = toggleAvailable(plan, m, id, 6);
    expect(p1.assignments[id].available).toEqual([1, 2, 3, 4, 5]);
    expect(toggleAvailable(p1, m, id, 6).assignments[id].available).toBeUndefined(); // back to the default
    expect(resetAvailable(p1, id).assignments[id].available).toBeUndefined();
  });
  it('volunteer tick, clear automatic keeps hand placements', () => {
    const { m, plan } = small();
    const [a, b] = m.lines;
    let p = setLineSession(plan, a.id, 2);
    p = { ...p, assignments: { ...p.assignments, [b.id]: { ...p.assignments[b.id], session: 3 } } };
    p = clearAutomatic(setVolunteer(p, b.id, true));
    expect(p.assignments[a.id].session).toBe(2);
    expect(p.assignments[b.id]).toMatchObject({ session: null, volunteer: true });
  });
  it('group lock: a lock pins the session in the gym pattern; "Tool picks" removes it', () => {
    const { plan } = small();
    const s = settings();
    const withPattern = { ...plan, groupTypes: { yellow: { 1: 'silver', 2: 'silver', 3: 'si', 4: 'si', 5: 'silver', 6: 'si' } } };
    const r = setGroupLock(s, withPattern, 'yellow', 1, 'si');
    expect(r.settings.gyms.find((g) => g.id === 'yellow')?.groupLocks).toEqual({ 3: 'si', 1: 'si' });
    expect(r.plan.groupTypes.yellow[1]).toBe('si');
    const back = setGroupLock(r.settings, r.plan, 'yellow', 1, null);
    expect(back.settings.gyms.find((g) => g.id === 'yellow')?.groupLocks).toEqual({ 3: 'si' });
    expect(s.gyms.find((g) => g.id === 'yellow')?.groupLocks).toEqual({ 3: 'si' }); // original untouched
  });
});

describe('loadWithOverlay (event sessions laid over the stored settings)', () => {
  const overlay = (sessions: SaDoc['settings']['sessions']) => (s: SaDoc['settings']) => ({ ...s, sessions });
  const stored = (settingsObj: Record<string, unknown>) => ({ source: 'platform' as const, input: {}, settings: settingsObj, assignments: {} });
  const base = settingsPayload(emptyDoc(defaultSettings()));
  it('a differing overlay is a settings edit: the baseline is the stored settings, so it autosaves', () => {
    const other = defaultSettings().sessions.map((x, i) => (i === 0 ? { ...x, start: '08:00' } : x));
    const { doc, refs } = loadWithOverlay(stored(base), defaultSettings(), overlay(other));
    expect(doc.settings.sessions[0].start).toBe('08:00');
    expect(buildPatch(doc, refs).settings).toBeTruthy();
  });
  it('stored sessions with jsonb key order (sorted keys, incl. stretch / gymTimes) are NOT stale against the same overlay', () => {
    const sessions = defaultSettings().sessions.map((x, i) => (i === 1 ? { ...x, stretch: '07:00', gymTimes: { green: { stretch: '08:00', start: '09:00' } } } : { ...x, stretch: '06:30' }));
    // what Postgres jsonb returns: keys sorted shortest first, then alphabetically
    const jsonbOrder = (v: unknown): unknown => (Array.isArray(v) ? v.map(jsonbOrder) : v && typeof v === 'object'
      ? Object.fromEntries(Object.entries(v as object).sort(([a], [b]) => a.length - b.length || a.localeCompare(b)).map(([k, x]) => [k, jsonbOrder(x)])) : v);
    const storedSettings = { ...base, sessions: jsonbOrder(sessions) };
    expect(JSON.stringify(storedSettings.sessions)).not.toBe(JSON.stringify(sessions));
    const { doc, refs } = loadWithOverlay(stored(storedSettings), defaultSettings(), overlay(sessions));
    expect(isEmptyPatch(buildPatch(doc, refs))).toBe(true);
  });
  it('an identical overlay is not an edit', () => {
    const { doc, refs } = loadWithOverlay(stored(base), defaultSettings(), overlay(defaultSettings().sessions));
    expect(isEmptyPatch(buildPatch(doc, refs))).toBe(true);
  });
  it('stored settings that are missing save the overlaid settings', () => {
    const { doc, refs } = loadWithOverlay(stored({}), defaultSettings(), overlay(defaultSettings().sessions));
    expect(buildPatch(doc, refs).settings).toBeTruthy();
  });
  it('opening a plan that does not exist yet is not an edit', () => {
    const { doc, refs } = loadWithOverlay(null, defaultSettings(), overlay(defaultSettings().sessions.slice(0, 4)));
    expect(isEmptyPatch(buildPatch(doc, refs))).toBe(true);
  });
});

describe('creating the plan row', () => {
  it('the first save carries source, input and settings even when only the input changed (an upload before any settings edit)', () => {
    const base = emptyDoc(defaultSettings());
    const loaded = refsOf(base); // nothing stored yet: the loaded default doc is the baseline
    const uploaded: SaDoc = { ...base, input: { source: 'scoreflippers', loadedAt: 'x', athletes: [], clubs: [], surveys: [], pairs: [], warnings: [] } };
    const raw = buildPatch(uploaded, loaded);
    expect(raw.settings).toBeUndefined(); // buildPatch alone would leave settings out...
    const patch = ensureCreateParts(raw, uploaded);
    expect(patch.source).toBe('scoreflippers');
    expect(patch.input).toBe(uploaded.input);
    expect(patch.settings).toEqual(settingsPayload(uploaded));
    expect((patch.settings as { sessions?: unknown }).sessions).toBeTruthy();
    expect(patch.assignments).toBeUndefined();
  });
  it('keeps a changed part instead of overwriting it', () => {
    const base = emptyDoc(defaultSettings());
    const edited: SaDoc = { ...base, settings: { ...base.settings, sessions: base.settings.sessions.slice(0, 4) } };
    const patch = ensureCreateParts(buildPatch(edited, refsOf(base)), edited);
    expect((patch.settings as { sessions: unknown[] }).sessions).toHaveLength(4);
  });
});

describe('carryOver (re-upload)', () => {
  it('keeps hand edits for lines that still exist and lists the ones that lost them', () => {
    const { input, m, plan } = small();
    const [first, second] = m.lines;
    let p = setLineSession(plan, first.id, 5);
    p = toggleAvailable(p, m, first.id, 6);
    p = setVolunteer(p, second.id, true);
    p = { ...p, assignments: { ...p.assignments, 'Gone|green|Platinum': { session: 2, manual: true, volunteer: false }, 'Quiet|red|Diamond': { session: 3, manual: false, volunteer: false } } };
    // re-upload without club B
    const input2 = { ...input, clubs: input.clubs.filter((c) => c.clubKey !== 'B'), athletes: input.athletes.filter((a) => a.clubKey !== 'B') };
    const m2 = buildModel(input2, settings());
    const { plan: p2, lost } = carryOver(m2, p);
    expect(p2.assignments[first.id]).toMatchObject({ session: 5, manual: true, available: [1, 2, 3, 4, 5] });
    expect(m2.lineIndex.has(second.id)).toBe(false);
    expect(lost.map((l) => l.id).sort()).toEqual([second.id, 'Gone|green|Platinum'].sort()); // second lost its volunteer tick
    expect(lost.find((l) => l.id === second.id)?.what).toEqual(['its volunteer tick']);
    expect(lost.some((l) => l.id === 'Quiet|red|Diamond')).toBe(false); // an automatic pick is not a hand edit
    expect(Object.keys(p2.assignments)).toEqual(m2.lines.map((l) => l.id));
  });
  it('labels a gone line id readably', () => {
    expect(lineIdLabel('Club 001|yellow|Sapphire+Infinity')).toBe('Club 001 (yellow) Sapphire, Infinity');
  });
});

describe('save mapping and patch building', () => {
  const doc = (): SaDoc => {
    const { input, plan } = small();
    return { ...emptyDoc(settings()), input, plan };
  };
  it('round-trips through the stored shape', () => {
    const d = doc();
    const back = docFromStored({ source: 'scoreflippers', input: d.input as never, settings: settingsPayload(d), assignments: assignmentsPayload(d) }, defaultSettings());
    expect(back.plan).toEqual(d.plan);
    expect(back.input).toEqual(d.input);
    expect(back.settings.gyms).toEqual(d.settings.gyms);
    expect(back.levelMap).toEqual({});
  });
  it('a plan saved before Gold joined Yellow loads with Gold in the Silver group (renamed Silver/Gold)', () => {
    const old = defaultSettings();
    old.gyms = old.gyms.map((g) => (g.id !== 'yellow' ? g : {
      ...g, levelIds: ['Silver', 'Sapphire', 'Infinity'],
      groups: g.groups!.map((x) => (x.id === 'silver' ? { ...x, name: 'Silver', levelIds: ['Silver'] } : x)),
    }));
    const back = docFromStored({ source: 'scoreflippers', input: {}, settings: settingsPayload(emptyDoc(old)), assignments: {} }, defaultSettings());
    const y = back.settings.gyms.find((g) => g.id === 'yellow')!;
    expect(y.levelIds).toContain('Gold');
    expect(y.groups!.find((x) => x.id === 'silver')).toMatchObject({ name: 'Silver/Gold', levelIds: ['Silver', 'Gold'] });
    expect(y.groups!.find((x) => x.id === 'si')!.levelIds).toEqual(['Sapphire', 'Infinity']);
  });
  it('a missing / empty row gives an empty doc with the fallback settings; a bad settings blob falls back', () => {
    const fb = defaultSettings();
    expect(docFromStored(null, fb).settings).toBe(fb);
    expect(docFromStored({ source: 'scoreflippers', input: {}, settings: { junk: 1 }, assignments: {} }, fb).settings).toBe(fb);
    expect(docFromStored({ source: 'scoreflippers', input: {}, settings: {}, assignments: {} }, fb).input).toBeNull();
  });
  it('sends only what changed since the last save; the big input only when it changed', () => {
    const d = doc();
    const saved = refsOf(d);
    expect(isEmptyPatch(buildPatch(d, saved))).toBe(true);
    const edited = { ...d, plan: setVolunteer(d.plan, Object.keys(d.plan.assignments)[0], true) };
    const p1 = buildPatch(edited, saved);
    expect(Object.keys(p1)).toEqual(['assignments']);
    const p2 = buildPatch({ ...edited, settings: { ...edited.settings, fallbackCaps: { orange: 70 } } }, saved);
    expect(Object.keys(p2).sort()).toEqual(['assignments', 'settings']);
    const p3 = buildPatch({ ...edited, input: { ...(d.input as object) } as never }, saved);
    expect(Object.keys(p3).sort()).toEqual(['assignments', 'input']);
  });
  it('the first save carries source and everything', () => {
    expect(Object.keys(buildPatch(doc(), null)).sort()).toEqual(['assignments', 'input', 'settings', 'source']);
  });
  it('changing the source resends the input (server rule)', () => {
    const d = doc();
    const p = buildPatch({ ...d, source: 'platform' }, refsOf(d));
    expect(p.source).toBe('platform');
    expect(p.input).toBeDefined();
  });
});

describe('fillMissing', () => {
  it('adds unplaced entries for new lines (volunteer from notes) and returns the same plan when complete', () => {
    const { m, plan } = small();
    expect(fillMissing(m, plan)).toBe(plan);
    const partial = { ...plan, assignments: {} };
    const filled = fillMissing(m, partial);
    expect(Object.keys(filled.assignments)).toEqual(m.lines.map((l) => l.id));
    expect(filled.assignments[m.lines[0].id]).toMatchObject({ session: null, manual: false });
  });
});

describe('reservedIssues', () => {
  it('flags a reserved row on a session or gym the event does not have, and the engine ignores it with a warning', () => {
    const s = { ...settings(), sessions: settings().sessions.slice(0, 3), reserved: [{ label: 'GymACT', gym: 'orange', session: 6, perApparatus: 10 }, { label: 'Ok', gym: 'orange', session: 2, perApparatus: 5 }, { label: 'Lost', gym: 'nope', session: 1, perApparatus: 5 }] };
    const issues = reservedIssues(s);
    expect(issues.map((i) => i.index)).toEqual([0, 2]);
    expect(issues[0].text).toMatch(/Session 6 is not on this event/);
    const { input } = small();
    const m = buildModel(input, s);
    expect(m.warnings.filter((w) => /Reserved capacity/.test(w))).toHaveLength(2);
    expect(m.reservedLoad[0][2].every((x) => x === 5)).toBe(true);
    expect(m.reservedLoad.every((g) => g.length === 4)).toBe(true);
  });
});

describe('load bands', () => {
  it('green under 90%, amber from 90%, red over the cap, empty for none', () => {
    expect(loadBand(0, 85)).toBe('empty');
    expect(loadBand(76, 85)).toBe('ok');
    expect(loadBand(76.5, 85)).toBe('warn');
    expect(loadBand(85, 85)).toBe('warn');
    expect(loadBand(86, 85)).toBe('over');
  });
});

describe('on the 2026 fixture', () => {
  const fx = loadFixture2026();
  const m = buildModel(fx.input, defaultSettings());
  const plan = assignAll(m, emptyPlan(m));
  const statuses = allStatuses(m, plan);
  it('gym load counts reserved capacity against the cap and agrees with the model', () => {
    const load = gymLoad(m, plan);
    const orange = load.find((g) => g.gymId === 'orange')!;
    const s6 = orange.rows[5];
    expect(s6.cells.every((c) => c.reserved === 10 && c.load >= 10)).toBe(true);
    const yellow = load.find((g) => g.gymId === 'yellow')!;
    expect(yellow.rows[2].groupId).toBe('si');
    expect(yellow.rows[2].cap).toBe(80);
    expect(load.flatMap((g) => g.rows.flatMap((r) => r.cells)).some((c) => c.band === 'over')).toBe(false); // the engine never exceeds a cap
  });
  it('filters by gym, status, comparison difference and search', () => {
    const prior = priorSessions(m, fx.prior);
    const base = { model: m, plan, statuses, priorSess: prior, gym: 'all', status: 'all' as const, query: '' };
    expect(filterLines(base)).toHaveLength(m.lines.length);
    const orange = filterLines({ ...base, gym: 'orange' });
    expect(orange.length).toBeGreaterThan(0);
    expect(orange.every((i) => m.lines[i].gymId === 'orange')).toBe(true);
    const counts = filterCounts(m, plan, statuses, prior);
    expect(filterLines({ ...base, status: 'met' })).toHaveLength(counts.met);
    expect(filterLines({ ...base, status: 'problem' })).toHaveLength(counts.problem);
    expect(filterLines({ ...base, status: 'moved' })).toHaveLength(counts.moved);
    expect(counts.moved).toBeGreaterThan(0);
    const club = m.lines[10].club;
    expect(filterLines({ ...base, query: club.toUpperCase() }).every((i) => m.lines[i].club.toLowerCase().includes(club.toLowerCase()))).toBe(true);
    expect(filterLines({ ...base, status: 'moved', priorSess: null })).toHaveLength(0);
    const s2 = filterLines({ ...base, session: 2 });
    expect(s2.length).toBeGreaterThan(0);
    expect(s2.every((i) => plan.assignments[m.lines[i].id].session === 2)).toBe(true);
    const unplaced = m.lines.filter((l) => plan.assignments[l.id]?.session == null).length;
    expect(filterLines({ ...base, session: 'none' })).toHaveLength(unplaced);
    expect(filterLines({ ...base, session: 'all' })).toHaveLength(m.lines.length);
  });
  it('start from comparison fills non-hand lines with last year and leaves hand placements', () => {
    const id = m.lines[0].id;
    const hand = setLineSession(emptyPlan(m), id, 2);
    const p = startFromComparison(hand, m, fx.prior);
    expect(p.assignments[id]).toMatchObject({ session: 2, manual: true });
    const sess = priorSessions(m, fx.prior);
    const other = m.lines.find((l) => l.id !== id && sess[l.id].length)!;
    expect(p.assignments[other.id]).toMatchObject({ session: sess[other.id][0], manual: false });
  });
});
