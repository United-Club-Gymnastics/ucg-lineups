// Firestore access for the Session assignments document `meets/{meetId}/sessionAssignments/main` (admin-only by the catch-all
// rule in firestore.rules; no rule of its own). The document is the JSON-string fields built by `doc-codec.ts`.
// A save runs in a transaction and refuses when the stored `updatedAt` is not the one the caller loaded (someone else saved).
import { deleteField, doc, getDoc, runTransaction, type Firestore } from 'firebase/firestore';
import { assertMeetId } from './meet-paths';
import { SA_DOC_VERSION } from '../session-assignments/doc-codec';

export const saDocPath = (meetId: string): string => `meets/${assertMeetId(meetId)}/sessionAssignments/main`;
/** The big upload (`input`) and the previous year's file (`prior`) live in their own document so `main` stays small. */
export const saInputPath = (meetId: string): string => `meets/${assertMeetId(meetId)}/sessionAssignments/input`;
const INPUT_FIELDS = ['input', 'prior'] as const;
/** A single document is refused above this many bytes (Firestore's limit is 1 MiB), with a clear message instead of a failed write. */
export const SA_DOC_MAX_BYTES = 900_000;

const bytes = (s: string): number => new TextEncoder().encode(s).length;
/** Approximate stored size of a document: field names plus string values (every field here is a string or null). */
export function docBytes(d: Record<string, unknown>): number {
  return Object.entries(d).reduce((n, [k, v]) => n + bytes(k) + (typeof v === 'string' ? bytes(v) : 8), 32);
}
export class SaTooLargeError extends Error {
  which: 'main' | 'input';
  size: number;
  constructor(which: 'main' | 'input', size: number) {
    super(`The session assignments ${which === 'input' ? 'upload' : 'plan'} is too large to save (${Math.round(size / 1024)} KB; the limit is about ${Math.round(SA_DOC_MAX_BYTES / 1024)} KB). Nothing was saved. Remove some data or ask for help.`);
    this.which = which;
    this.size = size;
  }
}

export type SaSaveResult =
  | { ok: true; updatedAt: string }
  | { ok: false; conflict: true; updatedBy: string | null };

/** The stored fields (the input document's `input` / `prior` laid over `main`), or null when nothing was saved yet. A `main` saved
 *  before the split still holds `input` itself and loads as it is; the next save of the input moves it. A failed read throws. */
export async function loadSaDoc(db: Firestore, meetId: string): Promise<Record<string, unknown> | null> {
  const [main, inp] = await Promise.all([getDoc(doc(db, saDocPath(meetId))), getDoc(doc(db, saInputPath(meetId)))]);
  if (!main.exists()) return null;
  const out: Record<string, unknown> = { ...main.data() };
  if (inp.exists()) for (const k of INPUT_FIELDS) if (k in inp.data()) out[k] = inp.data()[k];
  return out;
}

/**
 * Write `fields` (only the parts that changed; everything when the document does not exist yet) if the stored `updatedAt` still
 * equals `expectedUpdatedAt` (null = "no document yet"). The new `updatedAt` is a fresh ISO time: it is only ever compared for
 * equality, so clock skew between admins does not matter.
 */
export async function saveSaFields(
  db: Firestore, meetId: string, fields: Record<string, unknown>, expectedUpdatedAt: string | null, by: string | null,
  now: () => Date = () => new Date(),
): Promise<SaSaveResult> {
  const ref = doc(db, saDocPath(meetId));
  const inputRef = doc(db, saInputPath(meetId));
  const updatedAt = now().toISOString();
  const split = Object.fromEntries(INPUT_FIELDS.filter((k) => k in fields).map((k) => [k, fields[k]]));
  const mainFields = Object.fromEntries(Object.entries(fields).filter(([k]) => !(INPUT_FIELDS as readonly string[]).includes(k)));
  const hasSplit = Object.keys(split).length > 0;
  return runTransaction(db, async (tx): Promise<SaSaveResult> => {
    const snap = await tx.get(ref);
    const stored = snap.exists() ? snap.data() : null;
    const storedAt = stored && typeof stored.updatedAt === 'string' ? stored.updatedAt : null;
    if (storedAt !== expectedUpdatedAt || (stored === null) !== (expectedUpdatedAt === null)) {
      return { ok: false, conflict: true, updatedBy: stored && typeof stored.updatedBy === 'string' ? stored.updatedBy : null };
    }
    // Size guard, before anything is written: the stored fields with this save laid over them (a legacy `input` on `main` is leaving).
    const after = { ...(stored ?? {}), ...mainFields };
    if (hasSplit) for (const k of INPUT_FIELDS) delete after[k];
    const mainSize = docBytes(after);
    if (mainSize > SA_DOC_MAX_BYTES) throw new SaTooLargeError('main', mainSize);
    const inputSize = docBytes(split);
    if (inputSize > SA_DOC_MAX_BYTES) throw new SaTooLargeError('input', inputSize);
    // Any edit after a publish flips the plan back to draft (the platform's rule); only the publish write itself sets `status`.
    // Both documents are written in this one transaction, which has just checked `main.updatedAt`: the conflict rule covers both.
    if (hasSplit) tx.set(inputRef, { ...split, updatedAt }, { merge: true });
    const legacy = hasSplit && stored ? Object.fromEntries(Object.keys(split).filter((k) => k in stored).map((k) => [k, deleteField()])) : {};
    if (stored) tx.update(ref, { ...(stored.status === 'published' && !('status' in fields) ? { status: 'draft' } : {}), ...mainFields, ...legacy, updatedAt, updatedBy: by });
    else tx.set(ref, { v: SA_DOC_VERSION, status: 'draft', ...mainFields, updatedAt, updatedBy: by });
    return { ok: true, updatedAt };
  });
}
