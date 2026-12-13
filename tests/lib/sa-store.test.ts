import { beforeEach, describe, expect, it, vi } from 'vitest';

const fs = vi.hoisted(() => {
  const tx = { get: vi.fn(), set: vi.fn(), update: vi.fn() };
  return {
    tx,
    doc: vi.fn((_db: unknown, ...p: string[]) => p.join('/')),
    getDoc: vi.fn(),
    runTransaction: vi.fn(async (_db: unknown, fn: (t: typeof tx) => Promise<unknown>) => fn(tx)),
  };
});
vi.mock('firebase/firestore', () => fs);

import { loadSaDoc, saDocPath, saveSaFields } from '../../src/lib/data/sa-store';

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

  it('creates the document when none exists and none was expected', async () => {
    fs.tx.get.mockResolvedValue(snap(null));
    const res = await saveSaFields(db, 'nat-1', { input: '{}' }, null, 'me@x.org', NOW);
    expect(res).toEqual({ ok: true, updatedAt: '2026-12-12T10:00:00.000Z' });
    expect(fs.tx.set).toHaveBeenCalledWith('meets/nat-1/sessionAssignments/main', { v: 1, status: 'draft', input: '{}', updatedAt: '2026-12-12T10:00:00.000Z', updatedBy: 'me@x.org' });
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
