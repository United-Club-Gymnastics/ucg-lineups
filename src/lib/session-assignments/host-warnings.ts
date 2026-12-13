// Copied from ucg-platform@e62f98a5 supabase/functions/_shared/session-assignments/platform.ts (only `splitMessage` and `hostLineWarnings`) — keep in sync by hand
// The rest of platform.ts (adapter, ledger, write planning) is platform-only and was not copied. Lineups never sets `host`, so
// `hostLineWarnings` always returns []; it stays because status.ts and review.ts call it.
import type { SaHostState } from './types';

export function splitMessage(g: { session: number; names: string[] }, gym: string): string {
  const who = g.names.join(', ');
  const verb = g.names.length === 1 ? 'is' : 'are';
  return g.session > 0 ? `Split by host: ${who} ${verb} in Session ${g.session}${gym ? ` (${gym})` : ''}` : `Split by host: ${who} ${verb} in a session that isn't in this plan's layout`;
}

/** The warnings the Assignments table shows for a line (split / cleared by the host). Pure; `athletes` are the line's. */
export function hostLineWarnings(host: SaHostState | undefined, line: { id: string; athletes: { regId?: string; name: string }[] }, gymName: string): string[] {
  if (!host) return [];
  const out = (host.splits[line.id] ?? []).map((g) => splitMessage(g, gymName));
  const cleared = new Set(host.unplacedByHost);
  const names = line.athletes.filter((x) => x.regId && cleared.has(x.regId)).map((x) => x.name);
  if (names.length) out.push(`${names.join(', ')} ${names.length === 1 ? 'has' : 'have'} no session on the platform. Publish puts them back with their team`);
  return out;
}
