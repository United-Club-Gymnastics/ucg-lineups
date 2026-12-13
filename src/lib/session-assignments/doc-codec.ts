// Written for ucg-lineups (not copied). Encode / decode the Session assignments document stored at
// `meets/{meetId}/sessionAssignments/main`. Firestore cannot hold nested arrays (`lineSplits: string[][]`, athlete lists, ...), so
// every part is stored as one JSON string field. Pure: no Firebase imports, so it is tested without a database.
import { defaultSettings } from './defaults';
import { docFromStored, emptyDoc, type SaDoc } from './plan-state';
import type { SaSettings } from './types';

export const SA_DOC_VERSION = 1;

/** The parts of a `SaDoc` that are saved separately (so the big `input` is rewritten only when it changes). */
export type SaPartKey = 'input' | 'settings' | 'levelMap' | 'questionMap' | 'prior' | 'plan' | 'synchroPicks';
export const ALL_PART_KEYS: SaPartKey[] = ['input', 'settings', 'levelMap', 'questionMap', 'prior', 'plan', 'synchroPicks'];

/** Document fields that carry JSON text. `priorName` is a plain string field stored beside `prior`. */
const JSON_FIELDS: SaPartKey[] = ALL_PART_KEYS;

export interface SaStoredMeta {
  status: 'draft' | 'published';
  publishedAt: string | null;
  publishedBy: string | null;
  /** Decoded `publishedSnapshot` (`SaPublishSnapshot`, validated by `parseSnapshot`); null until a publish. */
  publishedSnapshot: unknown;
  /** The recipient keys whose lines changed in the last publish (null = it was the first publish): lets "Download again" rebuild the same zip. */
  publishedChangedKeys: string[] | null;
  /** Opaque revision of the stored doc: compared for equality by the save transaction. Null = nothing stored yet. */
  updatedAt: string | null;
  updatedBy: string | null;
}

export const EMPTY_META: SaStoredMeta = { status: 'draft', publishedAt: null, publishedBy: null, publishedSnapshot: null, publishedChangedKeys: null, updatedAt: null, updatedBy: null };

/** What the doc looked like when last saved or loaded, by reference: reducers return a new object only for what they change. */
export type SaPartRefs = Record<SaPartKey, unknown> & { priorName: unknown };

export function partRefs(d: SaDoc): SaPartRefs {
  return { input: d.input, settings: d.settings, levelMap: d.levelMap, questionMap: d.questionMap, prior: d.prior, priorName: d.priorName, plan: d.plan, synchroPicks: d.synchroPicks };
}

/** The parts that differ from `saved` (all of them when nothing was saved or loaded yet). */
export function changedKeys(d: SaDoc, saved: SaPartRefs | null): SaPartKey[] {
  if (!saved) return [...ALL_PART_KEYS];
  const now = partRefs(d);
  return ALL_PART_KEYS.filter((k) => now[k] !== saved[k] || (k === 'prior' && now.priorName !== saved.priorName));
}

/** The Firestore fields for the given parts (JSON strings; `prior` also writes `priorName`). */
export function encodeParts(d: SaDoc, keys: SaPartKey[]): Record<string, string | null> {
  const out: Record<string, string | null> = {};
  for (const k of keys) {
    out[k] = JSON.stringify(k === 'input' ? d.input : d[k]);
    if (k === 'prior') out.priorName = d.priorName;
  }
  return out;
}

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

/** A present field that is not valid JSON throws: loading defaults over it and then autosaving would destroy the stored data. */
function parseField(raw: Record<string, unknown>, key: string): unknown {
  const v = raw[key];
  if (v === undefined || v === null) return undefined;
  if (typeof v !== 'string') throw new Error(`The stored "${key}" is not text. Ask for it to be checked before editing.`);
  try { return JSON.parse(v); } catch { throw new Error(`The stored "${key}" could not be read (broken JSON). Nothing was changed; ask for it to be checked before editing.`); }
}

/** The stored document (null when none exists) as the doc the tab edits, plus its meta. A new plan starts from `defaultSettings()`. */
export function decodeDoc(raw: Record<string, unknown> | null, fallback: SaSettings = defaultSettings()): { doc: SaDoc; meta: SaStoredMeta } {
  if (!raw) return { doc: emptyDoc(fallback), meta: { ...EMPTY_META } };
  const p: Partial<Record<SaPartKey, unknown>> = {};
  for (const k of JSON_FIELDS) p[k] = parseField(raw, k);
  const plan = isObj(p.plan) ? p.plan : {};
  const base = docFromStored({
    source: 'scoreflippers',
    input: isObj(p.input) ? p.input : {},
    settings: isObj(p.settings) ? p.settings : {},
    assignments: { lines: plan.assignments, groupTypes: plan.groupTypes, synchro: p.synchroPicks },
  }, fallback);
  const doc: SaDoc = {
    ...base,
    levelMap: isObj(p.levelMap) ? (p.levelMap as SaDoc['levelMap']) : {},
    questionMap: isObj(p.questionMap) ? (p.questionMap as SaDoc['questionMap']) : {},
    prior: isObj(p.prior) ? (p.prior as unknown as SaDoc['prior']) : null,
    priorName: typeof raw.priorName === 'string' ? raw.priorName : null,
  };
  const str = (v: unknown) => (typeof v === 'string' ? v : null);
  return {
    doc,
    meta: {
      status: raw.status === 'published' ? 'published' : 'draft',
      publishedAt: str(raw.publishedAt), publishedBy: str(raw.publishedBy),
      publishedSnapshot: raw.publishedSnapshot == null ? null : parseField(raw, 'publishedSnapshot'),
      publishedChangedKeys: (() => { const k = raw.publishedChangedKeys == null ? null : parseField(raw, 'publishedChangedKeys'); return Array.isArray(k) ? k.filter((x): x is string => typeof x === 'string') : null; })(),
      updatedAt: str(raw.updatedAt), updatedBy: str(raw.updatedBy),
    },
  };
}
