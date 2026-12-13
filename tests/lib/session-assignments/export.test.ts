// Copied from ucg-platform@e62f98a5 src/lib/session-assignments/export.test.ts — keep in sync by hand
import { describe, expect, it } from 'vitest';
import { loadFixture2026 } from '../../../src/lib/session-assignments/__fixtures__/load';
import { assignAll } from '../../../src/lib/session-assignments/assign';
import { defaultSettings } from '../../../src/lib/session-assignments/defaults';
import { EXPORT_COLUMNS, assignmentRows, assignmentSheets } from '../../../src/lib/session-assignments/export';
import { buildModel } from '../../../src/lib/session-assignments/lines';
import { emptyPlan } from '../../../src/lib/session-assignments/rules';

const fx = loadFixture2026();
const m = buildModel(fx.input, defaultSettings());

describe('assignment export', () => {
  it('one row per club × discipline × level, with the session, gym, day and start', () => {
    const plan = assignAll(m, emptyPlan(m));
    const rows = assignmentRows(m, plan);
    expect(rows).toHaveLength(m.lines.reduce((n, l) => n + l.levelIds.length, 0));
    const merged = m.lines.find((l) => l.levelIds.length > 1 && plan.assignments[l.id].session !== null)!;
    const mine = rows.filter((r) => r[0] === merged.club && r[4] === m.settings.gyms.find((g) => g.id === merged.gymId)!.name);
    const n = plan.assignments[merged.id].session!;
    expect(mine.filter((r) => r[3] === n).length).toBeGreaterThanOrEqual(merged.levelIds.length);
    const s = m.settings.sessions.find((x) => x.number === n)!;
    expect(mine.find((r) => r[3] === n)!.slice(5)).toEqual([s.day === 'thu' ? 'Thursday' : 'Friday', expect.stringMatching(/\d:\d\d [ap]m/), '']);
    expect(rows.every((r) => ['WAG', 'MAG', 'T&T'].includes(String(r[1])))).toBe(true);
  });
  it('lists an unplaced line with a blank session; one sheet per session after the full list', () => {
    const rows = assignmentRows(m, emptyPlan(m));
    expect(rows.every((r) => r[3] === '' && r[5] === '' && r[6] === '')).toBe(true);
    const sheets = assignmentSheets(m, assignAll(m, emptyPlan(m)));
    expect(sheets.map((x) => x.name)).toEqual(['Assignments', ...m.settings.sessions.map((s) => `Session ${s.number}`)]);
    expect(sheets[0].columns).toEqual(EXPORT_COLUMNS);
    expect(sheets.slice(1).reduce((n, x) => n + x.rows.length, 0)).toBe(sheets[0].rows.filter((r) => r[3] !== '').length);
  });
});
