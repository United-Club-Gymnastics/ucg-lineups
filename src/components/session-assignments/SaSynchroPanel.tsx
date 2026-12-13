// Ported from ucg-platform@e62f98a5 src/components/session-assignments/SaSynchroPanel.tsx — keep in sync by hand
// Changed: styled `Select`; Badge tones mapped to lineups'; no icons; the empty state is `SaEmpty`.
// Synchro pairs sub-tab (was a card under the Assignments table until 2026-11-12): who is paired, where each partner's T&T line is, and
// the synchro session the tool chose or the admin picked by hand.
import { useMemo } from 'react';
import { Badge } from '../ui';
import Select from '../Select';
import { sessionLabel, sessionShort } from '../../lib/session-assignments/format';
import { filterSynchro, synchroClubs, type SaSynchroFilters } from '../../lib/session-assignments/synchro-filter';
import { pairKey } from '../../lib/session-assignments/plan-state';
import type { SaModel } from '../../lib/session-assignments/types';
import type { SaWorkProps } from './SaAssignPanel';
import { SaEmpty } from './sa-shared';

export function SaSynchroPanel({ doc, model, synchro, update, busy, modelError, filters, setFilters }: Pick<SaWorkProps, 'doc' | 'synchro' | 'update' | 'modelError'> & {
  model: SaModel | null; busy: boolean;
  /** Held by the tab container so they survive a sub-tab switch (this panel unmounts), like the Assignments filters. */
  filters: SaSynchroFilters; setFilters: (patch: Partial<SaSynchroFilters>) => void;
}) {
  const input = doc.input;
  const person = useMemo(() => {
    const m = new Map<string, { name: string; club: string }>();
    const clubName = new Map(input?.clubs.map((c) => [c.clubKey, c.name]) ?? []);
    input?.athletes.forEach((a) => { if (!m.has(a.personKey)) m.set(a.personKey, { name: a.name, club: clubName.get(a.clubKey) ?? a.clubKey }); });
    return m;
  }, [input]);
  const who = (k: string) => person.get(k) ?? { name: k.split('|')[0], club: '' };
  const clubs = useMemo(() => synchroClubs(synchro, who), [synchro, person]); // eslint-disable-line react-hooks/exhaustive-deps
  const shown = useMemo(() => filterSynchro(synchro, who, model, filters), [synchro, person, model, filters]); // eslint-disable-line react-hooks/exhaustive-deps
  const pick = (key: string, v: string) => update((d) => {
    const next = { ...d.synchroPicks };
    if (v) next[key] = Number(v); else delete next[key];
    return { ...d, synchroPicks: next };
  });
  if (!model) return <SaEmpty title="No synchro pairs yet" error={modelError} />;
  return (
    <section className="sa-card" aria-labelledby="sa-sy-title">
      <h3 className="sa-title" id="sa-sy-title">Synchro pairs</h3>
      <p className="sa-muted">A pair does synchro in its T&amp;T session when both partners are there. When the clubs&apos; T&amp;T lines are in different sessions, or a partner has another discipline at that time, synchro moves to a session where both are free and they do the rest of their T&amp;T in their own session. You can pick the synchro session by hand.</p>
      <div className="sa-row" style={{ margin: '10px 0 6px' }}>
        <Select aria-label="Filter by club" value={filters.club} onChange={(v) => setFilters({ club: v })}
          options={[{ value: 'all', label: 'All clubs' }, ...clubs.map((c) => ({ value: c, label: c }))]} />
        <Select aria-label="Filter by session" value={String(filters.session)} onChange={(v) => setFilters({ session: v === 'all' ? 'all' : Number(v) })}
          options={[{ value: 'all', label: 'All sessions' }, ...model.settings.sessions.map((s) => ({ value: String(s.number), label: sessionShort(s) }))]} />
        <input className="input" type="search" placeholder="Search names, clubs, sessions" aria-label="Search synchro pairs" value={filters.query} onChange={(e) => setFilters({ query: e.target.value })} />
      </div>
      <p className="sa-muted" role="status">Showing {shown.length} of {synchro.length} pairs</p>
      <div className="sa-scroll"><table className="sa-table">
        <thead><tr><th>Partners</th><th className="num">T&amp;T sessions</th><th>Synchro</th><th>Pick by hand</th></tr></thead>
        <tbody>
          {shown.map((r) => {
            const a = who(r.a); const b = who(r.b);
            return (
              <tr key={r.key}>
                <td>{a.name} <span className="sa-muted">{a.club}</span><br />{b.name} <span className="sa-muted">{b.club}</span></td>
                <td className="num">{r.sessionA ?? '-'} / {r.sessionB ?? '-'}</td>
                <td>
                  {r.waiting && !r.hand ? <span className="sa-muted">Waiting for both T&amp;T lines</span>
                    : r.session === null ? <Badge tone="err">No session where both are free</Badge>
                      : r.hand ? <Badge tone="warn">Picked by hand · session {r.session}</Badge>
                        : r.own ? <Badge tone="ok">With their T&amp;T · session {r.session}</Badge>
                          : <Badge tone="info">Own session · {sessionLabel(model, r.session)}</Badge>}
                </td>
                <td className={r.hand ? 'sa-hand' : ''}>
                  <Select size="sm" disabled={busy} aria-label={`Synchro session for ${a.name} and ${b.name}`} value={doc.synchroPicks[pairKey(r.a, r.b)] === undefined ? '' : String(doc.synchroPicks[pairKey(r.a, r.b)])} onChange={(v) => pick(pairKey(r.a, r.b), v)}
                    options={[{ value: '', label: 'Automatic' }, ...model.settings.sessions.map((s) => ({ value: String(s.number), label: sessionShort(s) }))]} />
                </td>
              </tr>
            );
          })}
          {!synchro.length && <tr><td colSpan={4} className="sa-muted">No synchro pairs.</td></tr>}
          {synchro.length > 0 && !shown.length && <tr><td colSpan={4} className="sa-muted">No pairs match.</td></tr>}
        </tbody>
      </table></div>
    </section>
  );
}
