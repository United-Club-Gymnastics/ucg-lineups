// Firestore access for the Session assignments document `meets/{meetId}/sessionAssignments/main` (admin-only by the catch-all
// rule in firestore.rules; no rule of its own). The document is the JSON-string fields built by `doc-codec.ts`.
// A save runs in a transaction and refuses when the stored `updatedAt` is not the one the caller loaded (someone else saved).
import { doc, getDoc, runTransaction, type Firestore } from 'firebase/firestore';
import { assertMeetId } from './meet-paths';
import { SA_DOC_VERSION } from '../session-assignments/doc-codec';

export const saDocPath = (meetId: string): string => `meets/${assertMeetId(meetId)}/sessionAssignments/main`;

export type SaSaveResult =
  | { ok: true; updatedAt: string }
  | { ok: false; conflict: true; updatedBy: string | null };

/** The stored fields, or null when nothing was saved yet. A failed read throws. */
export async function loadSaDoc(db: Firestore, meetId: string): Promise<Record<string, unknown> | null> {
  const snap = await getDoc(doc(db, saDocPath(meetId)));
  return snap.exists() ? snap.data() : null;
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
  const updatedAt = now().toISOString();
  return runTransaction(db, async (tx): Promise<SaSaveResult> => {
    const snap = await tx.get(ref);
    const stored = snap.exists() ? snap.data() : null;
    const storedAt = stored && typeof stored.updatedAt === 'string' ? stored.updatedAt : null;
    if (storedAt !== expectedUpdatedAt || (stored === null) !== (expectedUpdatedAt === null)) {
      return { ok: false, conflict: true, updatedBy: stored && typeof stored.updatedBy === 'string' ? stored.updatedBy : null };
    }
    // Any edit after a publish flips the plan back to draft (the platform's rule); only the publish write itself sets `status`.
    if (stored) tx.update(ref, { ...(stored.status === 'published' && !('status' in fields) ? { status: 'draft' } : {}), ...fields, updatedAt, updatedBy: by });
    else tx.set(ref, { v: SA_DOC_VERSION, status: 'draft', ...fields, updatedAt, updatedBy: by });
    return { ok: true, updatedAt };
  });
}
