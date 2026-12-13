// Copied from ucg-platform@e62f98a5 src/lib/session-assignments/review.ts — keep in sync by hand
// What the Review tab shows (spec §6): what would block Publish, lines that missed their day (with the contact email and,
// per preferred session, why it wasn't used),
// volunteers per session, rotation-split warnings. Pure; Publish itself is Phase 3.
import { classify } from './assign';
import { hostLineWarnings } from './host-warnings';
import { groupTypeBlockers, publishBlockersFrom, reservedIssues, type ReservedIssue, type SaSynchroRow } from './publish';
import { createWork } from './rules';
import type { SaImportWarning, SaInput, SaModel, SaPlan, SaStatus } from './types';

export { synchroRows, type SaSynchroRow } from './publish';

export interface ReviewLine { lineId: string; club: string; label: string }
export interface ReviewSummary {
  counts: Record<SaStatus['kind'], number>;
  blocking: (ReviewLine & { text: string })[];
  synchroBlocking: SaSynchroRow[];
  /** `why`: one line per session the line asked for, saying why it wasn't used (the same notes Assignments shows). */
  missed: (ReviewLine & { session: number | null; email: string | null; why: string[] })[];
  mixed: (ReviewLine & { text: string })[]; // hand-placed in another level group's session: allowed, with a warning
  hostChanges: (ReviewLine & { text: string })[]; // platform only: a host split the team or cleared an athlete; Publish keeps the host's moves
  volunteers: { session: number; lines: ReviewLine[] }[];
  splits: SaImportWarning[];
  reservedProblems: ReservedIssue[];
  groupTypeProblems: string[]; // a grouped gym (Yellow) session in use with no level group set
  canPublish: boolean;
}

export function reviewSummary(m: SaModel, plan: SaPlan, statuses: Map<string, SaStatus>, input: SaInput | null, synchro: SaSynchroRow[]): ReviewSummary {
  const w = createWork(m, plan);
  const counts = { met: 0, day: 0, missed: 0, bad: 0, none: 0 };
  m.lines.forEach((l) => { counts[classify(w, l.index)]++; });
  const ref = (id: string): ReviewLine => { const l = m.lines[m.lineIndex.get(id) as number]; return { lineId: id, club: l.club, label: l.label }; };
  const blocking: ReviewSummary['blocking'] = [];
  const missed: ReviewSummary['missed'] = [];
  const mixed: ReviewSummary['mixed'] = [];
  const hostChanges: ReviewSummary['hostChanges'] = [];
  m.lines.forEach((l) => {
    const st = statuses.get(l.id);
    if (!st) return;
    const fromHost = new Set(hostLineWarnings(m.host, l, m.settings.gyms[l.gymIndex]?.name ?? ''));
    st.warnings?.forEach((text) => (fromHost.has(text) ? hostChanges : mixed).push({ ...ref(l.id), text }));
    if (st.kind === 'none' || st.kind === 'bad') blocking.push({ ...ref(l.id), text: st.problems?.join('; ') ?? 'Not placed' });
    else if (st.kind === 'missed') missed.push({ ...ref(l.id), session: plan.assignments[l.id]?.session ?? null, email: l.email, why: st.notes ?? [] });
  });
  const volunteers = Array.from({ length: m.sessionCount }, (_, k) => ({
    session: k + 1,
    lines: m.lines.filter((l) => plan.assignments[l.id]?.volunteer && plan.assignments[l.id]?.session === k + 1).map((l) => ref(l.id)),
  }));
  const reservedProblems = reservedIssues(m.settings);
  const groupTypeProblems = groupTypeBlockers(m, plan).map((b) => b.message);
  const synchroBlocking = synchro.filter((p) => !p.waiting && p.session === null);
  return {
    counts, blocking, synchroBlocking, missed, mixed, hostChanges, volunteers,
    splits: (input?.warnings ?? []).filter((x) => x.kind === 'rotation-split'),
    reservedProblems,
    groupTypeProblems,
    canPublish: publishBlockersFrom(m, plan, synchro).length === 0,
  };
}
