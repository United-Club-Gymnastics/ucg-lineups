// Copied from ucg-platform@e62f98a5 src/lib/session-assignments/status.ts — keep in sync by hand
// One status per line, with the reason for any miss (spec §4 "status.ts").
import { classify } from './assign';
import { hostLineWarnings } from './host-warnings';
import { availOf, createWork, dayOkAt, groupMixWarning, problemsAt, timeOkAt, type Work } from './rules';
import type { SaModel, SaPlan, SaStatus } from './types';

const DAY_NAME = { thu: 'Thu', fri: 'Fri' } as const;

export function statusOfWork(w: Work, i: number): SaStatus {
  const st = baseStatus(w, i);
  const mix = groupMixWarning(w, i);
  const line = w.m.lines[i];
  const warnings = [...(mix ? [mix] : []), ...hostLineWarnings(w.m.host, line, w.m.settings.gyms[line.gymIndex]?.name ?? '')];
  return warnings.length ? { ...st, warnings } : st;
}

function baseStatus(w: Work, i: number): SaStatus {
  const m = w.m;
  const kind = classify(w, i);
  const n = w.assigned[i];
  if (kind === 'none') {
    const why = [...new Set(availOf(w, i).flatMap((s) => problemsAt(w, i, s).map((p) => `Session ${s}: ${p.text}`)))];
    return { kind, label: 'Not placed', problems: why.length ? why : ['No session they can make'] };
  }
  if (n === null) throw new Error('unreachable');
  if (kind === 'bad') return { kind, label: 'Breaks a rule', problems: problemsAt(w, i, n).map((p) => p.text) };
  if (kind === 'met') return { kind, label: 'Met request' };
  // Say why the sessions they asked for weren't used, so a reviewer can see whether moving another line would help.
  const notes: string[] = [];
  for (let s = 1; s <= m.sessionCount; s++) {
    if (!dayOkAt(w, i, s) || !timeOkAt(w, i, s)) continue;
    const p = problemsAt(w, i, s);
    notes.push(`Session ${s} (${DAY_NAME[m.sessionDay[s]]} ${m.sessionTod[s]}): ${p.length ? p.map((x) => x.text).join('; ') : 'open, but scored lower (keeping club teams apart or balancing the gym)'}`);
  }
  return kind === 'day' ? { kind, label: 'Day only', notes } : { kind, label: 'Missed day', notes };
}

export function lineStatus(m: SaModel, plan: SaPlan, lineId: string): SaStatus {
  const i = m.lineIndex.get(lineId);
  if (i === undefined) throw new Error(`Unknown line ${lineId}`);
  return statusOfWork(createWork(m, plan), i);
}

export function allStatuses(m: SaModel, plan: SaPlan): Map<string, SaStatus> {
  const w = createWork(m, plan);
  return new Map(m.lines.map((l) => [l.id, statusOfWork(w, l.index)]));
}

export function statusCounts(m: SaModel, plan: SaPlan): Record<SaStatus['kind'], number> {
  const w = createWork(m, plan);
  const counts = { met: 0, day: 0, missed: 0, bad: 0, none: 0 };
  m.lines.forEach((l) => { counts[classify(w, l.index)]++; });
  return counts;
}
