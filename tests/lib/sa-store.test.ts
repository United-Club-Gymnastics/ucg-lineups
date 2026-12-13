import { beforeEach, describe, expect, it, vi } from 'vitest';

const fs = vi.hoisted(() => {
  const tx = { get: vi.fn(), set: vi.fn(), update: vi.fn() };
  return {
    tx,
    doc: vi.fn((_db: unknown, ...p: string[]) => p.join('/')),
    getDoc: vi.fn(),
    deleteField: vi.fn(() => '<delete>'),
    runTransaction: vi.fn(async (_db: unknown, fn: (t: typeof tx) => Promise<unknown>) => fn(tx)),
  };
});
vi.mock('firebase/firestore', () => fs);

import { loadSaDoc, saDocPath, saInputPath, saveSaFields, SA_DOC_MAX_BYTES, SaTooLargeError } from '../../src/lib/data/sa-store';

const db = {} as never;
const snap = (data: Record<string, unknown> | null) => ({ exists: () => data !== null, data: () => data });
const NOW = () => new Date('2026-12-12T10:00:00.000Z');
beforeEach(() => { vi.clearAllMocks(); });

describe('session assignments store', () => {
  it('lives at meets/{meetId}/sessionAssignments/main', async () => {
    expect(saDocPath('nat-1')).toBe('meets/nat-1/sessionAssignments/main');
    expect(() => saDocPath('a/b')).toThrow();
    fs.getDoc.mockResolvedValue(snap(null));
    expect(await loadSaDoc(db, 'nat-1')).toBeNull();
    fs.getDoc.mockResolvedValue(snap({ v: 1 }));
    expect(await loadSaDoc(db, 'nat-1')).toEqual({ v: 1 });
  });

  it('creates the document when none exists and none was expected; the input goes to its own document in the same transaction', async () => {
    fs.tx.get.mockResolvedValue(snap(null));
    const res = await saveSaFields(db, 'nat-1', { input: '{}', plan: '{}' }, null, 'me@x.org', NOW);
    expect(res).toEqual({ ok: true, updatedAt: '2026-12-12T10:00:00.000Z' });
    expect(fs.tx.set).toHaveBeenCalledWith('meets/nat-1/sessionAssignments/main', { v: 1, status: 'draft', plan: '{}', updatedAt: '2026-12-12T10:00:00.000Z', updatedBy: 'me@x.org' });
    expect(fs.tx.set).toHaveBeenCalledWith('meets/nat-1/sessionAssignments/input', { input: '{}', updatedAt: '2026-12-12T10:00:00.000Z' }, { merge: true });
    expect(fs.runTransaction).toHaveBeenCalledTimes(1);
    expect(fs.tx.update).not.toHaveBeenCalled();
  });

  it('a save that does not change the input touches main only', async () => {
    fs.tx.get.mockResolvedValue(snap({ updatedAt: 'T1' }));
    await saveSaFields(db, 'nat-1', { plan: '{}' }, 'T1', 'me@x.org', NOW);
    expect(fs.tx.set).not.toHaveBeenCalled();
  });

  it('an input save moves a legacy `input` off main and onto the input document', async () => {
    fs.tx.get.mockResolvedValue(snap({ updatedAt: 'T1', input: '{"old":1}' }));
    await saveSaFields(db, 'nat-1', { input: '{"new":1}', prior: 'null', priorName: null }, 'T1', 'me@x.org', NOW);
    expect(fs.tx.set).toHaveBeenCalledWith('meets/nat-1/sessionAssignments/input', { input: '{"new":1}', prior: 'null', updatedAt: '2026-12-12T10:00:00.000Z' }, { merge: true });
    expect(fs.tx.update).toHaveBeenCalledWith('meets/nat-1/sessionAssignments/main', { priorName: null, input: '<delete>', updatedAt: '2026-12-12T10:00:00.000Z', updatedBy: 'me@x.org' });
  });

  it('a conflict writes neither document', async () => {
    fs.tx.get.mockResolvedValue(snap({ updatedAt: 'T2' }));
    expect((await saveSaFields(db, 'nat-1', { input: '{}' }, 'T1', 'me@x.org', NOW)).ok).toBe(false);
    expect(fs.tx.set).not.toHaveBeenCalled();
    expect(fs.tx.update).not.toHaveBeenCalled();
  });

  it('loads both documents; a legacy input on main still loads; the input document wins', async () => {
    fs.getDoc.mockImplementation(async (p: string) => (p === saDocPath('nat-1') ? snap({ v: 1, plan: 'P', input: 'legacy', prior: 'oldprior' }) : snap({ input: 'new' })));
    expect(await loadSaDoc(db, 'nat-1')).toEqual({ v: 1, plan: 'P', input: 'new', prior: 'oldprior' });
    fs.getDoc.mockImplementation(async (p: string) => (p === saDocPath('nat-1') ? snap({ v: 1, input: 'legacy' }) : snap(null)));
    expect(await loadSaDoc(db, 'nat-1')).toEqual({ v: 1, input: 'legacy' });
    expect(saInputPath('nat-1')).toBe('meets/nat-1/sessionAssignments/input');
  });

  it('refuses a document over the size limit with a clear error and writes nothing', async () => {
    const big = 'x'.repeat(SA_DOC_MAX_BYTES + 10);
    fs.tx.get.mockResolvedValue(snap({ updatedAt: 'T1' }));
    await expect(saveSaFields(db, 'nat-1', { input: big }, 'T1', 'me@x.org', NOW)).rejects.toThrow(/upload is too large to save/);
    await expect(saveSaFields(db, 'nat-1', { plan: big }, 'T1', 'me@x.org', NOW)).rejects.toBeInstanceOf(SaTooLargeError);
    fs.tx.get.mockResolvedValue(snap({ updatedAt: 'T1', plan: 'x'.repeat(500_000) }));
    await expect(saveSaFields(db, 'nat-1', { publishedSnapshot: 'y'.repeat(500_000) }, 'T1', 'me@x.org', NOW)).rejects.toThrow(/plan is too large/);
    expect(fs.tx.set).not.toHaveBeenCalled();
    expect(fs.tx.update).not.toHaveBeenCalled();
  });

  it('updates only the given fields when the stored updatedAt is the one loaded', async () => {
    fs.tx.get.mockResolvedValue(snap({ updatedAt: 'T1', updatedBy: 'other@x.org' }));
    const res = await saveSaFields(db, 'nat-1', { plan: '{}' }, 'T1', 'me@x.org', NOW);
    expect(res.ok).toBe(true);
    expect(fs.tx.update).toHaveBeenCalledWith('meets/nat-1/sessionAssignments/main', { plan: '{}', updatedAt: '2026-12-12T10:00:00.000Z', updatedBy: 'me@x.org' });
  });

  it('an edit to a published plan puts it back to draft; the publish write itself keeps status published', async () => {
    fs.tx.get.mockResolvedValue(snap({ status: 'published', updatedAt: 'T1', updatedBy: 'other@x.org' }));
    await saveSaFields(db, 'nat-1', { plan: '{}' }, 'T1', 'me@x.org', NOW);
    expect(fs.tx.update).toHaveBeenLastCalledWith('meets/nat-1/sessionAssignments/main', { status: 'draft', plan: '{}', updatedAt: '2026-12-12T10:00:00.000Z', updatedBy: 'me@x.org' });
    await saveSaFields(db, 'nat-1', { status: 'published', publishedSnapshot: '{}' }, 'T1', 'me@x.org', NOW);
    expect(fs.tx.update).toHaveBeenLastCalledWith('meets/nat-1/sessionAssignments/main', { status: 'published', publishedSnapshot: '{}', updatedAt: '2026-12-12T10:00:00.000Z', updatedBy: 'me@x.org' });
  });

  it('a draft stays draft with no extra status field', async () => {
    fs.tx.get.mockResolvedValue(snap({ status: 'draft', updatedAt: 'T1' }));
    await saveSaFields(db, 'nat-1', { plan: '{}' }, 'T1', 'me@x.org', NOW);
    expect(fs.tx.update.mock.calls[0][1]).not.toHaveProperty('status');
  });

  it('refuses a stale save and says who saved', async () => {
    fs.tx.get.mockResolvedValue(snap({ updatedAt: 'T2', updatedBy: 'other@x.org' }));
    expect(await saveSaFields(db, 'nat-1', { plan: '{}' }, 'T1', 'me@x.org', NOW)).toEqual({ ok: false, conflict: true, updatedBy: 'other@x.org' });
    expect(fs.tx.update).not.toHaveBeenCalled();
    expect(fs.tx.set).not.toHaveBeenCalled();
  });

  it('refuses when someone created the document and we expected none', async () => {
    fs.tx.get.mockResolvedValue(snap({ updatedAt: 'T0', updatedBy: 'other@x.org' }));
    expect((await saveSaFields(db, 'nat-1', {}, null, 'me@x.org', NOW)).ok).toBe(false);
  });

  it('refuses when the document vanished after we loaded it', async () => {
    fs.tx.get.mockResolvedValue(snap(null));
    expect(await saveSaFields(db, 'nat-1', {}, 'T1', 'me@x.org', NOW)).toEqual({ ok: false, conflict: true, updatedBy: null });
  });
});
