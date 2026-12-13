// Ported from ucg-platform@e62f98a5 src/components/session-assignments/SaLoadPanel.tsx — keep in sync by hand
// Changed: Badge tones mapped to lineups'; no icons; the empty state is `SaEmpty`; the band cells use lineups' badge fills (see session-assignments.css).
// Gym load sub-tab (spec §6): routines per gym x session x apparatus against the cap. Green under 90%, amber 90% and
// up, red over (status pairs from index.css; the percentage is printed too, so colour is never the only signal).
import { useMemo } from 'react';
import { Badge } from '../ui';
import { gymLoad } from '../../lib/session-assignments/plan-state';
import { sessionLabel } from '../../lib/session-assignments/format';
import { GymTag, SaEmpty } from './sa-shared';
import type { SaWorkProps } from './SaAssignPanel';

export function SaLoadPanel({ model, plan, modelError }: Pick<SaWorkProps, 'model' | 'plan' | 'modelError'>) {
  const load = useMemo(() => (model ? gymLoad(model, plan) : []), [model, plan]);
  if (!model) return <SaEmpty title="No lines yet" error={modelError} />;
  return (
    <div>
      <p className="sa-muted">Routines per apparatus in each session, against the gym&apos;s cap (reserved capacity included).{' '}
        <Badge tone="ok">Under 90%</Badge> <Badge tone="warn">90% or more</Badge> <Badge tone="err">Over the cap</Badge></p>
      <div className="sa-grid-2">
        {load.map((g) => {
          const gym = model.settings.gyms.find((x) => x.id === g.gymId)!;
          const grouped = !!gym.groups && gym.groups.length > 1;
          return (
            <section key={g.gymId} className="sa-card" aria-label={`${g.name} gym load`}>
              <h3 className="sa-title"><GymTag colour={g.colour} name={g.name} /></h3>
              <p className="sa-muted">Cap {grouped ? gym.groups!.map((x) => `${model.capByGroup[model.settings.gyms.indexOf(gym)][x.id]} ${x.name}`).join(' · ') : g.rows[0]?.cap ?? 'none'}</p>
              <div className="sa-scroll"><table className="sa-table">
                <thead><tr><th>Session</th>{grouped && <th>Levels</th>}{gym.apparatus.map((a) => <th key={a} className="num">{a}</th>)}<th className="num">Lines</th></tr></thead>
                <tbody>
                  {g.rows.map((r) => (
                    <tr key={r.session}>
                      <td>{sessionLabel(model, r.session)}</td>
                      {grouped && <td>{r.groupName ?? '-'}</td>}
                      {r.cells.map((c) => (
                        <td key={c.apparatus} className={`sa-load ${c.band === 'empty' ? '' : c.band}`} title={`${c.apparatus}: ${c.load} of ${c.cap}${c.reserved ? ` (${c.reserved} reserved)` : ''}`}>
                          {c.load}<small>{c.load ? `${Math.round((c.load / c.cap) * 100)}%` : ''}</small>
                        </td>
                      ))}
                      <td className="num">{r.lines}</td>
                    </tr>
                  ))}
                </tbody>
              </table></div>
            </section>
          );
        })}
      </div>
    </div>
  );
}
