// Copied from ucg-platform@e62f98a5 src/lib/session-assignments/line-splits.test.ts — keep in sync by hand
// Split a club's T&T line by athlete (Julia 2026-11-12): model, assigner, export, email/snapshot, late placement, settings round-trip.
import { describe, expect, it } from 'vitest';
import { assignAll } from '../../../src/lib/session-assignments/assign';
import { EXPORT_COLUMNS, assignmentRows } from '../../../src/lib/session-assignments/export';
import { buildModel, lineSplitKey } from '../../../src/lib/session-assignments/lines';
import { docFromStored, emptyDoc, mergePartBack, moveAthletesToPart, settingsPayload, splitPart, type SaDoc } from '../../../src/lib/session-assignments/plan-state';
import { buildSnapshot, publishBlockers, renderAssignmentEmail, type SaSnapshotRecipient } from '../../../src/lib/session-assignments/publish';
import { emptyPlan, ruleBreaks } from '../../../src/lib/session-assignments/rules';
import { synchroPlan } from '../../../src/lib/session-assignments/synchro';
import { scene, settings, ans, type SceneAthlete } from '../../../src/lib/session-assignments/test-helpers';
import type { SaSettings } from '../../../src/lib/session-assignments/types';

const tnt = (club: string, person: string, level: string, apparatus = ['TR', 'DM']): SceneAthlete => ({ person, club, disc: 'TNT', level, apparatus });
const KEY = (club: string) => lineSplitKey(club, 'purple');
const pk = (club: string, person: string) => `${person}|${club}`;

const alumni = [tnt('Alumni', 'Avery', 'NF'), tnt('Alumni', 'Bram', 'IF'), tnt('Alumni', 'Cass', 'HF'), tnt('Alumni', 'Dev', 'IF'), tnt('Alumni', 'Mara', 'HF', ['TR', 'SY']), tnt('Alumni', 'Noor', 'HF', ['TR', 'SY'])];
const input = () => scene([{ key: 'Alumni' }, { key: 'Other' }, { key: 'Solo', independent: true }],
  [...alumni, tnt('Other', 'Olive', 'NF'), tnt('Solo', 'Sol', 'NF'), { person: 'Wag1', club: 'Alumni', disc: 'WAG', level: 'Platinum', apparatus: ['VT', 'UB', 'BB', 'FX'] }],
  [['Alumni', 'TNT', ans()], ['Alumni', 'WAG', ans()], ['Other', 'TNT', ans()], ['Solo', 'TNT', ans()]],
  [[pk('Alumni', 'Mara'), pk('Alumni', 'Noor')]]);
const withSplits = (lineSplits?: SaSettings['lineSplits']): SaSettings => ({ ...settings(), ...(lineSplits ? { lineSplits } : {}) });
const tntLines = (m: ReturnType<typeof buildModel>, club = 'Alumni') => m.lines.filter((l) => l.clubKey === club && l.discipline === 'TNT');

describe('buildModel with lineSplits', () => {
  it('no splits: one T&T line per club x gym, no split info', () => {
    const m = buildModel(input(), withSplits());
    expect(tntLines(m)).toHaveLength(1);
    expect(tntLines(m)[0].split).toBeUndefined();
  });

  it('part 1 keeps the normal id; part k is <id>~k; each part has its own athletes, levels and counts', () => {
    const base = tntLines(buildModel(input(), withSplits()))[0];
    const m = buildModel(input(), withSplits({ [KEY('Alumni')]: [[pk('Alumni', 'Cass'), pk('Alumni', 'Dev')], [pk('Alumni', 'Mara')]] }));
    const parts = tntLines(m);
    expect(parts.map((l) => l.id)).toEqual([base.id, `${base.id}~2`, `${base.id}~3`]);
    expect(parts.map((l) => l.split)).toEqual([
      { key: KEY('Alumni'), part: 1, parts: 3, baseId: base.id }, { key: KEY('Alumni'), part: 2, parts: 3, baseId: base.id }, { key: KEY('Alumni'), part: 3, parts: 3, baseId: base.id },
    ]);
    expect(parts[0].athletes.map((a) => a.name)).toEqual(['Avery', 'Bram', 'Noor']);
    expect(parts[1].athletes.map((a) => a.name)).toEqual(['Cass', 'Dev']);
    expect(parts[1].levelIds.sort()).toEqual(['HF', 'IF']);
    expect([...parts[0].levelIds].sort()).toEqual(['HF', 'IF', 'NF']);
    expect(parts[2].counts).toMatchObject({ TR: 1, SY: 1, DM: 0 });
    expect(parts[1].counts).toMatchObject({ TR: 2, DM: 2 });
    expect(parts[1].label).toBe('All T&T · part 2 of 3');
    expect(parts.reduce((n, l) => n + l.personKeys.length, 0)).toBe(alumni.length);
    // the WAG line and other clubs are untouched
    expect(m.lines.filter((l) => l.clubKey === 'Alumni' && l.discipline === 'WAG')).toHaveLength(1);
    expect(tntLines(m, 'Other')).toHaveLength(1);
  });

  it('parts conflict with each other (never one session) and are not each other\'s clubLines; other lines still list them', () => {
    const m = buildModel(input(), withSplits({ [KEY('Alumni')]: [[pk('Alumni', 'Cass')]] }));
    const [p1, p2] = tntLines(m);
    expect(p1.conflicts).toContain(p2.index);
    expect(p2.conflicts).toContain(p1.index);
    expect(p1.clubLines).not.toContain(p2.index);
    expect(p2.clubLines).not.toContain(p1.index);
    const wag = m.lines.find((l) => l.clubKey === 'Alumni' && l.discipline === 'WAG')!;
    expect(wag.clubLines).toEqual(expect.arrayContaining([p1.index, p2.index]));
  });

  it('ignores unknown personKeys, drops empty parts, and ignores a split that would leave part 1 empty', () => {
    const base = tntLines(buildModel(input(), withSplits()))[0];
    const m = buildModel(input(), withSplits({ [KEY('Alumni')]: [['nobody|Alumni'], [], [pk('Alumni', 'Cass'), 'ghost']] }));
    expect(tntLines(m).map((l) => l.id)).toEqual([base.id, `${base.id}~2`]);
    expect(tntLines(m)[1].athletes.map((a) => a.name)).toEqual(['Cass']);
    expect(tntLines(buildModel(input(), withSplits({ [KEY('Alumni')]: [['nobody|Alumni']] })))).toHaveLength(1);
    const all = buildModel(input(), withSplits({ [KEY('Alumni')]: [alumni.map((a) => pk('Alumni', a.person))] }));
    expect(tntLines(all)).toHaveLength(1);
    // an athlete listed in two parts stays in the first
    const twice = buildModel(input(), withSplits({ [KEY('Alumni')]: [[pk('Alumni', 'Cass')], [pk('Alumni', 'Cass'), pk('Alumni', 'Dev')]] }));
    expect(tntLines(twice).map((l) => l.athletes.map((a) => a.name))).toEqual([['Avery', 'Bram', 'Mara', 'Noor'], ['Cass'], ['Dev']]);
  });

  it('independents and MAG/WAG lines are never split', () => {
    const solo = buildModel(input(), withSplits({ [lineSplitKey('Solo', 'purple')]: [[pk('Solo', 'Sol')]], [lineSplitKey('Alumni', 'green')]: [[pk('Alumni', 'Wag1')]], [lineSplitKey('Alumni', 'red')]: [[pk('Alumni', 'Wag1')]] }));
    expect(solo.lines.filter((l) => l.clubKey === 'Solo')).toHaveLength(1);
    expect(solo.lines.filter((l) => l.split)).toHaveLength(0);
  });
});

describe('assigner and rules with split parts', () => {
  const splitSettings = withSplits({ [KEY('Alumni')]: [[pk('Alumni', 'Cass'), pk('Alumni', 'Dev')], [pk('Alumni', 'Avery')]] });

  it('Assign the rest never puts two parts of one line in one session', () => {
    const m = buildModel(input(), splitSettings);
    const plan = assignAll(m, emptyPlan(m));
    const parts = tntLines(m);
    const sessions = parts.map((l) => plan.assignments[l.id].session);
    expect(sessions.every((s) => s !== null)).toBe(true);
    expect(new Set(sessions).size).toBe(parts.length);
    expect(ruleBreaks(m, plan)).toEqual([]);
  });

  it('two parts in one session by hand is a rule break and a Publish blocker ("other part")', () => {
    const m = buildModel(input(), splitSettings);
    const plan = assignAll(m, emptyPlan(m));
    const [p1, p2] = tntLines(m);
    plan.assignments[p2.id] = { ...plan.assignments[p2.id], session: plan.assignments[p1.id].session, manual: true };
    expect(ruleBreaks(m, plan).some((b) => b.problems.some((p) => p.kind === 'shared'))).toBe(true);
    expect(publishBlockers(m, plan, {}).some((b) => b.kind === 'rule' && /other part \(part 2\) is in this session/.test(b.message) && !/Shares athletes/.test(b.message))).toBe(true);
  });

  it('synchro partners in different parts still get a session where both are free', () => {
    const m = buildModel(input(), withSplits({ [KEY('Alumni')]: [[pk('Alumni', 'Mara')]] }));
    const plan = assignAll(m, emptyPlan(m));
    const [r] = synchroPlan(m, plan);
    expect(r.sessionA).not.toBe(r.sessionB);
    expect(r.session).not.toBeNull();
    expect(r.own).toBe(false);
  });
});

describe('export rows', () => {
  it('has a trailing Athlete column; a split line gives one row per athlete, others stay blank', () => {
    expect(EXPORT_COLUMNS[EXPORT_COLUMNS.length - 1]).toBe('Athlete');
    const m = buildModel(input(), withSplits({ [KEY('Alumni')]: [[pk('Alumni', 'Cass'), pk('Alumni', 'Dev')]] }));
    const plan = assignAll(m, emptyPlan(m));
    const rows = assignmentRows(m, plan);
    expect(rows.every((r) => r.length === EXPORT_COLUMNS.length)).toBe(true);
    const alu = rows.filter((r) => r[0] === 'Alumni' && r[1] === 'T&T');
    expect(alu).toHaveLength(alumni.length);
    const [p1, p2] = tntLines(m);
    const byAthlete = Object.fromEntries(alu.map((r) => [r[7], r]));
    expect(byAthlete.Cass[3]).toBe(plan.assignments[p2.id].session);
    expect(byAthlete.Dev[2]).toBe('IF');
    expect(byAthlete.Avery[3]).toBe(plan.assignments[p1.id].session);
    expect(rows.filter((r) => r[0] !== 'Alumni' || r[1] !== 'T&T').every((r) => r[7] === '')).toBe(true);
    // unsplit: unchanged shape, Athlete blank
    const plain = assignmentRows(buildModel(input(), withSplits()), assignAll(buildModel(input(), withSplits()), emptyPlan(buildModel(input(), withSplits()))));
    expect(plain.filter((r) => r[0] === 'Alumni' && r[1] === 'T&T').length).toBe(3);
    expect(plain.every((r) => r[7] === '')).toBe(true);
  });
});

describe('snapshot and email', () => {
  it('only the parts of a split line carry sorted athlete names; the email lists them under the row (html and text)', () => {
    const m = buildModel(input(), withSplits({ [KEY('Alumni')]: [[pk('Alumni', 'Dev'), pk('Alumni', 'Cass')]] }));
    const plan = assignAll(m, emptyPlan(m));
    const r = buildSnapshot(m, plan, {}).recipients.find((x) => x.key === 'Alumni')!;
    const tntRows = r.lines.filter((l) => l.discipline === 'T&T');
    expect(tntRows.map((l) => l.athletes)).toEqual(expect.arrayContaining([['Avery', 'Bram', 'Mara', 'Noor'], ['Cass', 'Dev']]));
    expect(r.lines.find((l) => l.discipline === 'WAG')!.athletes).toBeUndefined();
    const e = renderAssignmentEmail(r, { eventName: 'N', updated: false });
    expect(e.text).toContain('  Athletes: Cass, Dev');
    expect(e.html).toContain('Athletes: Cass, Dev');
  });

  it('an unsplit snapshot has no athletes key', () => {
    const m = buildModel(input(), withSplits());
    const plan = assignAll(m, emptyPlan(m));
    const r = buildSnapshot(m, plan, {}).recipients.find((x) => x.key === 'Other')!;
    expect(JSON.stringify(r)).not.toContain('athletes');
    const legacy: SaSnapshotRecipient = { key: r.key, name: r.name, independent: r.independent, ...(r.account ? { account: true } : {}), emails: r.emails, synchro: r.synchro,
      lines: r.lines.map((l) => ({ lineId: l.lineId, discipline: l.discipline, levels: l.levels, session: l.session, day: l.day, stretch: l.stretch, start: l.start, gym: l.gym })) };
    expect(legacy.lines.length).toBe(r.lines.length); // (platform test also compared `contentHash`; publish-run.ts is platform-only)
    const e = renderAssignmentEmail(r, { eventName: 'N', updated: false });
    expect(e.text).not.toContain('Athletes:');
    expect(e.html).not.toContain('Athletes:');
  });
});

describe('settings round-trip and split/merge helpers', () => {
  it('lineSplits survive settingsPayload -> docFromStored, so the edge function rebuilds the same model', () => {
    const s = withSplits({ [KEY('Alumni')]: [[pk('Alumni', 'Cass')]] });
    const doc: SaDoc = { ...emptyDoc(s), input: input() };
    const stored = JSON.parse(JSON.stringify({ source: 'scoreflippers', input: doc.input, settings: settingsPayload(doc), assignments: { lines: {}, groupTypes: {}, synchro: {} } }));
    const back = docFromStored(stored, settings());
    expect(back.settings.lineSplits).toEqual(s.lineSplits);
    expect(buildModel(back.input!, back.settings).lines.map((l) => l.id)).toEqual(buildModel(doc.input!, s).lines.map((l) => l.id));
  });

  it('splitPart moves athletes to a new last part (from part 1 or from a later part); mergePartBack returns them and renumbers saved assignments', () => {
    let doc: SaDoc = { ...emptyDoc(withSplits()), input: input() };
    const model = () => buildModel(doc.input!, doc.settings);
    let m = model();
    const base = tntLines(m)[0];
    doc = splitPart(doc, m, base.id, [pk('Alumni', 'Cass'), pk('Alumni', 'Dev')]);
    expect(doc.settings.lineSplits).toEqual({ [KEY('Alumni')]: [[pk('Alumni', 'Cass'), pk('Alumni', 'Dev')]] });
    m = model();
    doc = splitPart(doc, m, `${base.id}~2`, [pk('Alumni', 'Dev')]);
    expect(doc.settings.lineSplits![KEY('Alumni')]).toEqual([[pk('Alumni', 'Cass')], [pk('Alumni', 'Dev')]]);
    m = model();
    doc = { ...doc, plan: { ...doc.plan, assignments: { ...doc.plan.assignments, [`${base.id}~2`]: { session: 2, manual: true, volunteer: false }, [`${base.id}~3`]: { session: 5, manual: true, volunteer: false } } } };
    doc = mergePartBack(doc, m, `${base.id}~2`);
    expect(doc.settings.lineSplits![KEY('Alumni')]).toEqual([[pk('Alumni', 'Dev')]]);
    expect(doc.plan.assignments[`${base.id}~2`].session).toBe(5);
    expect(doc.plan.assignments[`${base.id}~3`]).toBeUndefined();
    m = model();
    doc = mergePartBack(doc, m, `${base.id}~2`);
    expect(doc.settings.lineSplits).toBeUndefined();
    expect(tntLines(model())).toHaveLength(1);
  });
});

describe('moveAthletesToPart', () => {
  const four = () => {
    // Avery,Bram,Cass,Dev,Mara,Noor: part 2 = Cass,Dev ; part 3 = Mara
    const doc: SaDoc = { ...emptyDoc(withSplits({ [KEY('Alumni')]: [[pk('Alumni', 'Cass'), pk('Alumni', 'Dev')], [pk('Alumni', 'Mara')]] })), input: input() };
    const m = buildModel(doc.input!, doc.settings);
    const base = tntLines(m)[0].id;
    const withPlan: SaDoc = { ...doc, plan: { ...doc.plan, assignments: Object.fromEntries([[base, 1], [`${base}~2`, 2], [`${base}~3`, 3]].map(([id, n]) => [id, { session: n as number, manual: true, volunteer: false }])) } };
    return { doc: withPlan, m, base };
  };
  const lists = (d: SaDoc) => d.settings.lineSplits?.[KEY('Alumni')];

  it('part 1 -> part 2, and part 2 -> part 1', () => {
    const { doc, m, base } = four();
    const a = moveAthletesToPart(doc, m, base, [pk('Alumni', 'Avery')], 2);
    expect(lists(a)).toEqual([[pk('Alumni', 'Cass'), pk('Alumni', 'Dev'), pk('Alumni', 'Avery')], [pk('Alumni', 'Mara')]]);
    const m2 = buildModel(a.input!, a.settings);
    const b = moveAthletesToPart(a, m2, `${base}~2`, [pk('Alumni', 'Dev')], 1);
    expect(lists(b)).toEqual([[pk('Alumni', 'Avery'), pk('Alumni', 'Cass')], [pk('Alumni', 'Mara')]]);
    expect(tntLines(buildModel(b.input!, b.settings)).map((l) => l.athletes.length)).toEqual([3, 2, 1]);
    expect(b.plan.assignments).toEqual(doc.plan.assignments); // nothing emptied: assignments untouched
  });

  it('all of a part into an existing part removes it: later parts renumber and their assignments shift', () => {
    const { doc, m, base } = four();
    const a = moveAthletesToPart(doc, m, `${base}~2`, [pk('Alumni', 'Cass'), pk('Alumni', 'Dev')], 3);
    expect(lists(a)).toEqual([[pk('Alumni', 'Mara'), pk('Alumni', 'Cass'), pk('Alumni', 'Dev')]]);
    expect(a.plan.assignments[base].session).toBe(1);
    expect(a.plan.assignments[`${base}~2`].session).toBe(3);
    expect(a.plan.assignments[`${base}~3`]).toBeUndefined();
    expect(tntLines(buildModel(a.input!, a.settings))).toHaveLength(2);
  });

  it('emptying part 1 into part 2 makes part 2 the new part 1 (its assignment moves to the line id)', () => {
    const doc: SaDoc = { ...emptyDoc(withSplits({ [KEY('Alumni')]: [[pk('Alumni', 'Cass')]] })), input: input() };
    const m = buildModel(doc.input!, doc.settings);
    const base = tntLines(m)[0].id;
    const d2: SaDoc = { ...doc, plan: { ...doc.plan, assignments: { [base]: { session: 1, manual: true, volunteer: false }, [`${base}~2`]: { session: 4, manual: true, volunteer: false } } } };
    const all1 = tntLines(m)[0].personKeys;
    const a = moveAthletesToPart(d2, m, base, all1, 2);
    expect(a.settings.lineSplits).toBeUndefined();
    expect(a.plan.assignments[base].session).toBe(4);
    expect(a.plan.assignments[`${base}~2`]).toBeUndefined();
    expect(tntLines(buildModel(a.input!, a.settings))).toHaveLength(1);
  });

  it('to a new part: leaves someone behind, starts unplaced; bad targets and nobody-to-move change nothing', () => {
    const { doc, m, base } = four();
    const a = moveAthletesToPart(doc, m, `${base}~2`, [pk('Alumni', 'Dev')], 'new');
    expect(lists(a)).toEqual([[pk('Alumni', 'Cass')], [pk('Alumni', 'Mara')], [pk('Alumni', 'Dev')]]);
    expect(a.plan.assignments[`${base}~4`]).toBeUndefined();
    expect(moveAthletesToPart(doc, m, `${base}~3`, [pk('Alumni', 'Mara')], 'new')).toBe(doc);
    expect(moveAthletesToPart(doc, m, base, [pk('Alumni', 'Avery')], 1)).toBe(doc);
    expect(moveAthletesToPart(doc, m, base, [pk('Alumni', 'Avery')], 9)).toBe(doc);
    expect(moveAthletesToPart(doc, m, base, [pk('Alumni', 'Cass')], 2)).toBe(doc);
  });
});

describe('shared-athlete wording', () => {
  it('problemsAt names each shared line by label and session, without the club', () => {
    const pat: SceneAthlete[] = [tnt('A', 'Pat', 'NF'), { person: 'Pat', club: 'A', disc: 'WAG', level: 'Platinum', apparatus: ['VT', 'UB', 'BB', 'FX'] }];
    const m = buildModel(scene([{ key: 'A' }], pat, [['A', 'TNT', ans()], ['A', 'WAG', ans()]]), settings());
    const plan = emptyPlan(m);
    m.lines.forEach((l) => { plan.assignments[l.id] = { session: 2, manual: true, volunteer: false }; });
    const texts = ruleBreaks(m, plan).flatMap((b) => b.problems.filter((p) => p.kind === 'shared').map((p) => p.text));
    expect(texts.length).toBeGreaterThan(0);
    texts.forEach((t) => { expect(t).toMatch(/^Shares athletes with .+ · Session 2$/); expect(t).not.toContain('A All'); });
  });
});
