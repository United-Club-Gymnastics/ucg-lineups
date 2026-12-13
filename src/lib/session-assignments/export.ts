// Copied from ucg-platform@e62f98a5 src/lib/session-assignments/export.ts — keep in sync by hand
// The assignments export (spec §7 "Export"): one row per club × discipline × level, for entering into ScoreFlippers. A merged
// line (several levels in one session) gives one row per level; T&T lists each level. Unplaced lines are listed with a blank
// session so nothing silently drops out. Pure: the panel hands the rows to `downloadWorkbook`.
import { DAY_LABELS, fmtStart } from './format';
import type { SaModel, SaPlan } from './types';

/** The sheet shape `downloadWorkbook` takes (ucg-platform `src/lib/host-export.ts` `SheetModel`; only the type was copied). */
export interface SheetModel {
  name: string;
  columns: string[];
  /** Cells are text, numbers, or real booleans (Excel shows TRUE / FALSE and can filter on them). */
  rows: (string | number | boolean)[][];
}

const DISC_LABEL = { WAG: 'WAG', MAG: 'MAG', TNT: 'T&T' } as const;
const DISC_ORDER = { WAG: 0, MAG: 1, TNT: 2 } as const;

// The trailing Athlete column is filled only for the lines of a split club x gym (one row per athlete, their level, their part's session).
export const EXPORT_COLUMNS = ['Club / Independent', 'Discipline', 'Level', 'Session', 'Gym', 'Day', 'Start', 'Athlete'];

export function assignmentRows(m: SaModel, plan: SaPlan): (string | number)[][] {
  const names = m.settings.levelNames ?? {};
  const gymName = new Map(m.settings.gyms.map((g) => [g.id, g.name]));
  const sessionDef = new Map(m.settings.sessions.map((s) => [s.number, s]));
  const levelOrder = new Map(m.settings.gyms.flatMap((g) => g.levelIds).map((id, i) => [id, i]));
  const rows: { club: string; disc: keyof typeof DISC_LABEL; level: string; levelId: string; session: number | null; gym: string; athlete: string }[] = [];
  m.lines.forEach((l) => {
    const session = plan.assignments[l.id]?.session ?? null;
    const gym = gymName.get(l.gymId) ?? l.gymId;
    if (l.split) l.athletes.forEach((at) => rows.push({ club: l.club, disc: l.discipline, level: names[at.levelId] ?? at.levelId, levelId: at.levelId, session, gym, athlete: at.name }));
    else l.levelIds.forEach((id) => rows.push({ club: l.club, disc: l.discipline, level: names[id] ?? id, levelId: id, session, gym, athlete: '' }));
  });
  rows.sort((a, b) => a.club.localeCompare(b.club, 'en') || DISC_ORDER[a.disc] - DISC_ORDER[b.disc]
    || (levelOrder.get(a.levelId) ?? 0) - (levelOrder.get(b.levelId) ?? 0) || a.athlete.localeCompare(b.athlete, 'en'));
  return rows.map((r) => {
    const s = r.session === null ? undefined : sessionDef.get(r.session);
    return [r.club, DISC_LABEL[r.disc], r.level, r.session ?? '', r.gym, s ? DAY_LABELS[s.day] : '', s ? fmtStart(s.start) : '', r.athlete];
  });
}

/** The workbook: the full list, then one sheet per session (like the 2026 "ClubsInd in Session N" tabs). */
export function assignmentSheets(m: SaModel, plan: SaPlan): SheetModel[] {
  const all = assignmentRows(m, plan);
  const perSession = m.settings.sessions.map((s) => ({ name: `Session ${s.number}`, columns: EXPORT_COLUMNS, rows: all.filter((r) => r[3] === s.number) }));
  return [{ name: 'Assignments', columns: EXPORT_COLUMNS, rows: all }, ...perSession];
}
