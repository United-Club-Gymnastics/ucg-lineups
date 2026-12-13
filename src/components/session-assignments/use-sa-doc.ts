// Ported from ucg-platform@e62f98a5 src/components/session-assignments/use-sa-plan-doc.ts (substantially rewritten for Firestore).
// Loads the meet's session-assignments document when the tab opens and autosaves edits, debounced, through the shared `Autosaver`
// (so `SaveIndicator` shows Saving / Saved / error + Try again). A save carries the `updatedAt` it loaded; if someone else saved
// since, the transaction refuses, the document is reloaded and a notice says who saved.
import { useCallback, useEffect, useRef, useState } from 'react';
import { auth, db } from '../../lib/firebase';
import { Autosaver, type SaveState } from '../../lib/autosave';
import { loadSaDoc, saveSaFields } from '../../lib/data/sa-store';
import { ALL_PART_KEYS, changedKeys, decodeDoc, encodeParts, partRefs, type SaPartRefs, type SaStoredMeta, EMPTY_META } from '../../lib/session-assignments/doc-codec';
import type { SaDoc } from '../../lib/session-assignments/plan-state';
import { defaultSettings } from '../../lib/session-assignments/defaults';

const DEBOUNCE_MS = 1200;

export function useSaDoc(meetId: string) {
  const [doc, setDoc] = useState<SaDoc | null>(null);
  const [meta, setMeta] = useState<SaStoredMeta>(EMPTY_META);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [save, setSave] = useState<SaveState>({ kind: 'idle' });
  const [notice, setNotice] = useState<string | null>(null);
  const docRef = useRef<SaDoc | null>(null);
  // What is stored: the refs the edits are compared with, the `updatedAt` the next save must match, and whether the doc exists.
  const saved = useRef<{ refs: SaPartRefs | null; updatedAt: string | null; exists: boolean }>({ refs: null, updatedAt: null, exists: false });
  const queue = useRef<Promise<void>>(Promise.resolve());
  const conflicted = useRef(false);
  const saver = useRef<Autosaver<SaDoc> | null>(null);

  /** Show what was read (or the error). Called from promise callbacks, never synchronously in an effect body. */
  const show = useCallback((read: { raw: Record<string, unknown> | null } | { error: unknown }, conflictBy?: string | null) => {
    try {
      if ('error' in read) throw read.error;
      const { doc: next, meta: m } = decodeDoc(read.raw, defaultSettings());
      saved.current = { refs: partRefs(next), updatedAt: m.updatedAt, exists: read.raw !== null };
      docRef.current = next;
      setDoc(next);
      setMeta(m);
      setLoadError(null);
      if (conflictBy !== undefined) setNotice(`${conflictBy ?? 'Another admin'} saved changes; reloaded. Your last edits were not saved.`);
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : 'Could not load the session assignments.');
    }
  }, []);

  const load = useCallback((conflictBy?: string | null): Promise<void> => (
    loadSaDoc(db, meetId).then((raw) => show({ raw }, conflictBy), (error: unknown) => show({ error }))
  ), [meetId, show]);

  // Load on open; a result that arrives after the meet changed or the tab closed is ignored.
  useEffect(() => {
    let live = true;
    loadSaDoc(db, meetId).then((raw) => { if (live) show({ raw }); }, (error: unknown) => { if (live) show({ error }); });
    return () => { live = false; };
  }, [meetId, show]);

  /** Write the doc's changes, one save at a time (a second save waits for the first so it carries the new `updatedAt`). */
  const write = useCallback((_key: string, d: SaDoc): Promise<void> => {
    const job = queue.current.then(async () => {
      const keys = saved.current.exists ? changedKeys(d, saved.current.refs) : ALL_PART_KEYS;
      if (keys.length === 0) return;
      const res = await saveSaFields(db, meetId, encodeParts(d, keys), saved.current.updatedAt, auth.currentUser?.email ?? null);
      if (res.ok) {
        saved.current = { refs: partRefs(d), updatedAt: res.updatedAt, exists: true };
        setMeta((m) => ({ ...m, updatedAt: res.updatedAt }));
      } else {
        conflicted.current = true;
        saver.current?.clear();
        await load(res.updatedBy);
      }
    });
    queue.current = job.catch(() => undefined);
    return job;
  }, [meetId, load]);

  useEffect(() => {
    const onState = (s: SaveState) => {
      // A conflict reloaded the document: that is not a "Saved".
      if (conflicted.current && s.kind === 'saved') { conflicted.current = false; setSave({ kind: 'idle' }); return; }
      setSave(s);
    };
    const a = new Autosaver<SaDoc>(write, onState, DEBOUNCE_MS);
    saver.current = a;
    const onBeforeUnload = (e: BeforeUnloadEvent) => { if (a.hasPending) { e.preventDefault(); e.returnValue = ''; } };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => {
      window.removeEventListener('beforeunload', onBeforeUnload);
      void a.flush(); // leaving the tab with an edit waiting: send it now
    };
  }, [write]);

  const update = useCallback((fn: (d: SaDoc) => SaDoc) => {
    const cur = docRef.current;
    if (!cur) return;
    const next = fn(cur);
    if (next === cur) return;
    docRef.current = next;
    setDoc(next);
    saver.current?.schedule('main', next);
  }, []);

  const retry = useCallback(() => { void saver.current?.flush(); }, []);
  const dismissNotice = useCallback(() => setNotice(null), []);

  return { doc, meta, loadError, save, notice, dismissNotice, update, retry };
}
