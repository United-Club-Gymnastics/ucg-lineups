// Ported from ucg-platform@e62f98a5 tests/components/session-assignments-download.test.ts — keep in sync by hand
// Added: `draftDownload` (the session filter on the draft download; lineups only).
import { describe, expect, it, vi } from 'vitest';
import { runDownload } from '../../src/components/session-assignments/download-helpers';
import { loadFixture2026 } from '../../src/lib/session-assignments/__fixtures__/load';
import { defaultSettings } from '../../src/lib/session-assignments/defaults';
import { draftDownload } from '../../src/lib/session-assignments/draft-download';
import { buildModel } from '../../src/lib/session-assignments/lines';
import { assignAll } from '../../src/lib/session-assignments/assign';
import { emptyPlan } from '../../src/lib/session-assignments/rules';

describe('runDownload', () => {
  it('stays silent on success and reports + logs a failure', async () => {
    const onError = vi.fn();
    await runDownload(async () => {}, onError);
    expect(onError).not.toHaveBeenCalled();
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    await runDownload(async () => { throw new Error('Failed to fetch dynamically imported module'); }, onError);
    expect(onError).toHaveBeenCalledWith(expect.stringContaining('Failed to fetch dynamically imported module'));
    expect(log).toHaveBeenCalled();
    log.mockRestore();
  });
});

describe('draftDownload', () => {
  const model = buildModel(loadFixture2026().input, defaultSettings());
  const plan = assignAll(model, emptyPlan(model));
  it('all sessions: the full workbook (Assignments + one sheet per session), DRAFT in the name', () => {
    const d = draftDownload(model, plan, 'all', '2026-12-12');
    expect(d.filename).toBe('Session assignments DRAFT 2026-12-12.xlsx');
    expect(d.sheets.map((s) => s.name)).toEqual(['Assignments', ...model.settings.sessions.map((s) => `Session ${s.number}`)]);
  });
  it('one session: only that session\'s sheet, and the number in the name', () => {
    const d = draftDownload(model, plan, 3, '2026-12-12');
    expect(d.filename).toBe('Session assignments DRAFT session 3 2026-12-12.xlsx');
    expect(d.sheets.map((s) => s.name)).toEqual(['Session 3']);
    expect(d.sheets[0].rows.length).toBeGreaterThan(0);
    expect(d.sheets[0].rows.every((r) => r[3] === 3)).toBe(true);
  });
  it('a session that does not exist falls back to the full workbook rather than an empty file', () => {
    expect(draftDownload(model, plan, 99, '2026-12-12').sheets.length).toBe(1 + model.settings.sessions.length);
  });
});
