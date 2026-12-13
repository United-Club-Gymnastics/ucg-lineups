import { describe, expect, it } from 'vitest';
import { loadFixture2026 } from '../../../src/lib/session-assignments/__fixtures__/load';
import { defaultSettings } from '../../../src/lib/session-assignments/defaults';
import { ALL_PART_KEYS, changedKeys, decodeDoc, encodeParts, partRefs } from '../../../src/lib/session-assignments/doc-codec';
import { buildModel } from '../../../src/lib/session-assignments/lines';
import { emptyDoc, type SaDoc } from '../../../src/lib/session-assignments/plan-state';
import { emptyPlan } from '../../../src/lib/session-assignments/rules';

const fx = loadFixture2026();

function fullDoc(): SaDoc {
  const settings = { ...defaultSettings(), lineSplits: { 'club-1|purple': [['p1', 'p2'], ['p3']] }, sessionsUrl: 'https://example.test/live' };
  settings.sessions[1] = { ...settings.sessions[1], stretch: '12:00', gymTimes: { orange: { start: '12:45' } } };
  const m = buildModel(fx.input, defaultSettings());
  const plan = emptyPlan(m);
  const first = m.lines[0].id;
  plan.assignments[first] = { ...plan.assignments[first], session: 2, manual: true, available: [2, 3] };
  return {
    ...emptyDoc(settings),
    input: fx.input, levelMap: { XS: 'Silver' }, questionMap: { 'When do you arrive?': 'arrival' },
    prior: fx.prior, priorName: 'actual2026.xlsx', plan, synchroPicks: { 'a|b': 4 },
  };
}

/** Firestore refuses nested arrays anywhere in a field value; JSON strings are always fine. */
const isFirestoreSafe = (v: unknown): boolean => typeof v === 'string' || v === null;

describe('doc codec', () => {
  it('stores every part as a JSON string (no nested arrays reach Firestore)', () => {
    const fields = encodeParts(fullDoc(), ALL_PART_KEYS);
    expect(Object.values(fields).every(isFirestoreSafe)).toBe(true);
    expect(JSON.parse(fields.settings as string).lineSplits['club-1|purple']).toEqual([['p1', 'p2'], ['p3']]);
    expect(fields.priorName).toBe('actual2026.xlsx');
  });

  it('round-trips the whole doc, including the fixture input and nested arrays', () => {
    const d = fullDoc();
    const fields = encodeParts(d, ALL_PART_KEYS);
    const { doc, meta } = decodeDoc({ ...fields, v: 1, status: 'draft', updatedAt: '2026-12-12T10:00:00.000Z', updatedBy: 'a@unitedclubgymnastics.org' });
    expect(doc.input).toEqual(d.input);
    expect(doc.settings).toEqual(d.settings);
    expect(doc.levelMap).toEqual(d.levelMap);
    expect(doc.questionMap).toEqual(d.questionMap);
    expect(doc.prior).toEqual(d.prior);
    expect(doc.priorName).toBe('actual2026.xlsx');
    expect(doc.plan).toEqual(d.plan);
    expect(doc.synchroPicks).toEqual(d.synchroPicks);
    expect(meta).toMatchObject({ status: 'draft', updatedAt: '2026-12-12T10:00:00.000Z', updatedBy: 'a@unitedclubgymnastics.org', publishedSnapshot: null });
  });

  it('starts a new plan from defaultSettings() when nothing is stored', () => {
    const { doc, meta } = decodeDoc(null);
    expect(doc.settings).toEqual(defaultSettings());
    expect(doc.input).toBeNull();
    expect(meta.updatedAt).toBeNull();
  });

  it('decodes the published snapshot and status', () => {
    const { meta } = decodeDoc({ status: 'published', publishedAt: 'x', publishedBy: 'y', publishedSnapshot: JSON.stringify({ a: [[1]] }) });
    expect(meta).toMatchObject({ status: 'published', publishedAt: 'x', publishedBy: 'y', publishedSnapshot: { a: [[1]] } });
  });

  it('decodes the keys that changed in the last publish (null when absent or not a list)', () => {
    expect(decodeDoc({ publishedChangedKeys: JSON.stringify(['a', 'b', 3]) }).meta.publishedChangedKeys).toEqual(['a', 'b']);
    expect(decodeDoc({ publishedChangedKeys: 'null' }).meta.publishedChangedKeys).toBeNull();
    expect(decodeDoc({}).meta.publishedChangedKeys).toBeNull();
    expect(decodeDoc(null).meta.publishedChangedKeys).toBeNull();
  });

  it('refuses to decode a broken field (so defaults are never autosaved over stored data)', () => {
    expect(() => decodeDoc({ input: '{not json' })).toThrow(/input/);
    expect(() => decodeDoc({ plan: 42 })).toThrow(/plan/);
  });

  it('only the changed parts are written, by reference', () => {
    const d = fullDoc();
    const saved = partRefs(d);
    expect(changedKeys(d, saved)).toEqual([]);
    expect(changedKeys({ ...d, plan: { ...d.plan } }, saved)).toEqual(['plan']);
    expect(changedKeys({ ...d, settings: { ...d.settings } }, saved)).toEqual(['settings']);
    expect(changedKeys({ ...d, prior: null, priorName: null }, saved)).toEqual(['prior']);
    expect(changedKeys({ ...d, priorName: 'other.xlsx' }, saved)).toEqual(['prior']);
    expect(changedKeys(d, null)).toEqual(ALL_PART_KEYS);
    expect(Object.keys(encodeParts(d, ['plan']))).toEqual(['plan']);
  });

  it('measures the fixture doc well under the 1 MiB Firestore limit', () => {
    const fields = encodeParts(fullDoc(), ALL_PART_KEYS);
    const bytes = Object.entries(fields).reduce((n, [k, v]) => n + k.length + (typeof v === 'string' ? new TextEncoder().encode(v).length : 0), 0);
    console.info(`session-assignments doc size for the 2026 fixture: ${bytes} bytes (${Object.entries(fields).map(([k, v]) => `${k}=${typeof v === 'string' ? v.length : 0}`).join(', ')})`);
    expect(bytes).toBeLessThan(700 * 1024);
  });
});
