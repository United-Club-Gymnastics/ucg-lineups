// Copied from ucg-platform@e62f98a5 supabase/functions/_shared/session-assignments/synchro.ts — keep in sync by hand
// Shared with the publish-session-assignments edge function (Deno): keep this file pure (no DOM, no Node, no Deno, no import.meta).
// Synchro (decision 2026-11-01): a pair does SY in their T&T session when both partners are there. When the two
// clubs' T&T lines are in different sessions, or a partner has another discipline at that time, SY moves to a
// session where both partners are free (and they do the rest of their T&T in their own session).
import { createWork } from './rules';
import type { SaModel, SaPlan, SaSynchroResult } from './types';

export function synchroFromAssigned(m: SaModel, assigned: (number | null)[]): SaSynchroResult[] {
  const busy = (pk: string, n: number): boolean => (m.personLines.get(pk) ?? []).some((i) => assigned[i] === n);
  return m.pairs.map((p) => {
    const sa = p.lineA >= 0 ? assigned[p.lineA] : null;
    const sb = p.lineB >= 0 ? assigned[p.lineB] : null;
    const freeFor = (pk: string, line: number, n: number) => (line >= 0 && assigned[line] === n) || !busy(pk, n);
    let session: number | null;
    let own = false;
    if (sa !== null && sa === sb) { session = sa; own = true; }
    else {
      const order = [sa, sb, ...Array.from({ length: m.sessionCount }, (_, i) => i + 1)].filter((n): n is number => n !== null);
      session = order.find((n) => freeFor(p.a, p.lineA, n) && freeFor(p.b, p.lineB, n)) ?? null;
    }
    return { a: p.a, b: p.b, sessionA: sa ?? null, sessionB: sb ?? null, session, own };
  });
}

export function synchroPlan(m: SaModel, plan: SaPlan): SaSynchroResult[] {
  return synchroFromAssigned(m, createWork(m, plan).assigned);
}

/** Key of a synchro pair in the plan's hand-picked sessions: the two personKeys in input order. */
export const pairKey = (a: string, b: string): string => `${a}|${b}`;
