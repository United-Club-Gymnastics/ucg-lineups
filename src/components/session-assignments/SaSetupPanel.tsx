// Ported from ucg-platform@e62f98a5 src/components/session-assignments/SaSetupPanel.tsx — substantially rewritten.
// Sessions & gyms sub-tab: the sessions editor (new here), level groups per grouped gym, the arrival -> earliest-session table, caps
// per gym and level group, and reserved capacity (GymACT seeded). The platform's read-only "Sessions" table is replaced by
// `SaSessionsEditor`; native selects became the styled `Select`; the busy fieldset (no assignment run here yet) is dropped.
import Select from '../Select';
import { Badge } from '../ui';
import { ARRIVAL_IDS, ARRIVAL_LABELS, type SaGym, type SaReserved, type SaSettings } from '../../lib/session-assignments/types';
import { DAY_LABELS, sessionOption, sessionShort } from '../../lib/session-assignments/format';
import { reservedIssues, setGroupLock } from '../../lib/session-assignments/plan-state';
import { sessionsOfDays } from '../../lib/session-assignments/setup-helpers';
import { GymTag, type SaPanelProps } from './sa-shared';
import { SaSessionsEditor } from './SaSessionsEditor';

const disciplineLabel = (d: string) => (d === 'TNT' ? 'T&T' : d);
const num = (v: string): number | null => { const n = Math.round(Number(v)); return v.trim() !== '' && Number.isFinite(n) && n > 0 ? Math.min(n, 999) : null; };

export function SaSetupPanel({ doc, model, update, busy = false }: SaPanelProps & { busy?: boolean }) {
  const s = doc.settings;
  const setSettings = (fn: (x: SaSettings) => SaSettings) => update((d) => ({ ...d, settings: fn(d.settings) }));
  const setGym = (id: string, fn: (g: SaGym) => SaGym) => setSettings((x) => ({ ...x, gyms: x.gyms.map((g) => (g.id === id ? fn(g) : g)) }));
  const setReserved = (fn: (r: SaReserved[]) => SaReserved[]) => setSettings((x) => ({ ...x, reserved: fn(x.reserved) }));
  const grouped = s.gyms.filter((g) => g.groups && g.groups.length > 1);
  const count = s.sessions.length;
  const issues = reservedIssues(s);

  // A day whose sessions are all locked must still have one session of each level group.
  const dayWarnings = grouped.flatMap((g) => sessionsOfDays(s).flatMap(({ day, numbers }) => {
    if (numbers.length < (g.groups?.length ?? 0) || !numbers.every((n) => g.groupLocks?.[n])) return [];
    const missing = (g.groups ?? []).filter((gr) => !numbers.some((n) => g.groupLocks?.[n] === gr.id));
    return missing.length ? [`${g.name}: ${DAY_LABELS[day]} has no ${missing.map((m) => m.name).join(' or ')} session`] : [];
  }));

  return (
    <fieldset className="sa-fieldset" disabled={busy}>
    <div className="sa-panel">
      {busy && <p className="sa-note" role="status">An assignment run is in progress. Wait for it to finish or stop it on Assignments.</p>}
      <SaSessionsEditor doc={doc} update={update} />

      <div className="sa-grid-2">
        {grouped.length > 0 && (
          <section className="sa-card" aria-labelledby="sa-grp-title">
            <h3 className="sa-title" id="sa-grp-title">Level groups per session</h3>
            <div className="sa-scroll"><table className="sa-table">
              <thead><tr><th scope="col">Session</th>{grouped.map((g) => <th scope="col" key={g.id}>{g.name} gym runs</th>)}</tr></thead>
              <tbody>
                {s.sessions.map((x) => (
                  <tr key={x.number}>
                    <td>{sessionShort(x)}</td>
                    {grouped.map((g) => {
                      const now = doc.plan.groupTypes[g.id]?.[x.number];
                      const nowName = g.groups?.find((gr) => gr.id === now)?.name;
                      return (
                        <td key={g.id}>
                          <Select size="sm" aria-label={`${g.name} gym levels in session ${x.number}`} value={g.groupLocks?.[x.number] ?? ''}
                            onChange={(v) => update((d) => { const r = setGroupLock(d.settings, d.plan, g.id, x.number, v || null); return { ...d, settings: r.settings, plan: r.plan }; })}
                            options={[{ value: '', label: `Tool picks${nowName ? ` (now ${nowName})` : ''}` }, ...(g.groups ?? []).map((gr) => ({ value: gr.id, label: `Always ${gr.name}` }))]} />
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table></div>
            {grouped.map((g) => <p key={g.id} className="sa-muted">{g.groups?.map((gr) => gr.name).join(' sessions and ')} sessions share the {g.name} gym. The tool picks which is which when it assigns, keeping at least one of each per day. Setting a session to &quot;Always&quot; pins it.</p>)}
            {dayWarnings.map((w) => <p key={w}><Badge tone="err">{w}</Badge></p>)}
          </section>
        )}

        <section className="sa-card" aria-labelledby="sa-arr-title">
          <h3 className="sa-title" id="sa-arr-title">Arrival → first session they can make</h3>
          <p className="sa-muted">Sets each line&apos;s available sessions. Change a single line by hand in Assignments (Can make) if their notes say otherwise.</p>
          <div className="sa-scroll"><table className="sa-table">
            <thead><tr><th scope="col">Arrival answer</th><th scope="col">Earliest session</th></tr></thead>
            <tbody>
              {ARRIVAL_IDS.map((a) => (
                <tr key={a}>
                  <td>{ARRIVAL_LABELS[a]}</td>
                  <td>
                    <Select size="sm" aria-label={`Earliest session for ${ARRIVAL_LABELS[a]}`} value={String(s.arrivalTable[a])}
                      onChange={(v) => setSettings((x) => ({ ...x, arrivalTable: { ...x.arrivalTable, [a]: Number(v) } }))}
                      options={s.sessions.map((x) => ({ value: String(x.number), label: sessionShort(x) }))} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table></div>
        </section>
      </div>

      <section className="sa-card" aria-labelledby="sa-gyms-title">
        <h3 className="sa-title" id="sa-gyms-title">Gyms and caps</h3>
        <p className="sa-muted">The cap is the most routines on any one apparatus in one session. Leave it empty to use the 2026 number for the gym colour (Orange 75, Green 92, Red and Yellow 85). A level group&apos;s cap overrides the gym cap in the sessions where that group runs.</p>
        <div className="sa-scroll"><table className="sa-table">
          <thead><tr><th scope="col">Gym</th><th scope="col">Discipline</th><th scope="col">Levels</th><th scope="col">Apparatus</th><th scope="col">Cap per apparatus</th></tr></thead>
          <tbody>
            {s.gyms.map((g) => {
              const fallback = s.fallbackCaps[g.colour];
              return (
                <tr key={g.id}>
                  <td><GymTag colour={g.colour} name={g.name} /></td>
                  <td>{disciplineLabel(g.discipline)}</td>
                  <td>{g.groups && g.groups.length > 1 ? g.groups.map((gr) => `${gr.levelIds.join(', ')} (${gr.name} sessions)`).join(' · ') : g.levelIds.join(', ')}</td>
                  <td>{g.apparatus.join(' ')}</td>
                  <td>
                    <div className="sa-row">
                      <label>{g.groups && g.groups.length > 1 ? 'Gym ' : ''}<input type="number" min={1} max={999} value={g.cap ?? ''} placeholder={fallback ? String(fallback) : 'none'} aria-label={`Cap for ${g.name}`}
                        onChange={(e) => setGym(g.id, (x) => ({ ...x, cap: num(e.target.value) }))} /></label>
                      {g.groups && g.groups.length > 1 && g.groups.map((gr) => (
                        <label key={gr.id}>{gr.name} sessions <input type="number" min={1} max={999} value={gr.cap ?? ''} placeholder="gym cap" aria-label={`Cap for ${g.name} ${gr.name} sessions`}
                          onChange={(e) => setGym(g.id, (x) => ({ ...x, groups: x.groups?.map((y) => (y.id === gr.id ? { ...y, cap: num(e.target.value) } : y)) }))} /></label>
                      ))}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table></div>
      </section>

      <section className="sa-card" aria-labelledby="sa-res-title">
        <h3 className="sa-title" id="sa-res-title">Reserved capacity</h3>
        <p className="sa-muted">Choose the gym and session GymACT uses. Each row holds routines back in a gym and session (GymACT takes 10 on every MAG apparatus in Orange Session 6 by default). They count against the cap like a placed line, show in Gym load, and are not emailed or exported as a club line.</p>
        {s.reserved.length === 0 ? <p className="sa-muted">None.</p> : (
          <div className="sa-scroll"><table className="sa-table">
            <thead><tr><th scope="col">Label</th><th scope="col">Gym</th><th scope="col">Session</th><th scope="col">Routines per apparatus</th><th scope="col"><span className="sr-only">Remove</span></th></tr></thead>
            <tbody>
              {s.reserved.map((r, i) => {
                const per = typeof r.perApparatus === 'number' ? r.perApparatus : Math.max(0, ...Object.values(r.perApparatus));
                const edit = (patch: Partial<SaReserved>) => setReserved((all) => all.map((x, k) => (k === i ? { ...x, ...patch } : x)));
                const issue = issues.find((x) => x.index === i);
                return (
                  <tr key={i}>
                    <td><input type="text" value={r.label} aria-label={`Label of reserved capacity ${i + 1}`} onChange={(e) => edit({ label: e.target.value })} /></td>
                    <td><Select size="sm" aria-label={`Gym of ${r.label || 'reserved capacity'}`} value={r.gym} onChange={(v) => edit({ gym: v })} options={s.gyms.map((g) => ({ value: g.id, label: g.name }))} /></td>
                    <td>
                      <Select size="sm" aria-label={`Session of ${r.label || 'reserved capacity'}`} value={String(r.session)} onChange={(v) => edit({ session: Number(v) })}
                        options={[
                          ...(s.sessions.some((x) => x.number === r.session) ? [] : [{ value: String(r.session), label: `Session ${r.session} (not in the table)` }]),
                          ...s.sessions.map((x) => ({ value: String(x.number), label: sessionOption(x) })),
                        ]} />
                      {issue && <div className="sa-why" role="alert"><Badge tone="err">Not counted</Badge> {issue.text}</div>}
                    </td>
                    <td><input type="number" min={0} max={999} value={per} aria-label={`Routines per apparatus for ${r.label || 'reserved capacity'}`} onChange={(e) => edit({ perApparatus: Math.max(0, Math.min(999, Math.round(Number(e.target.value)) || 0)) })} /></td>
                    <td><button type="button" className="btn ghost small" aria-label={`Remove ${r.label || 'reserved capacity'}`} onClick={() => setReserved((all) => all.filter((_, k) => k !== i))}>Remove</button></td>
                  </tr>
                );
              })}
            </tbody>
          </table></div>
        )}
        <div className="sa-row" style={{ marginTop: 10 }}>
          <button type="button" className="btn ghost small" disabled={!s.gyms.length || !count}
            onClick={() => setReserved((all) => [...all, { label: 'Reserved', gym: s.gyms[0].id, session: 1, perApparatus: 10 }])}>Add reserved capacity</button>
          {!model && <span className="sa-muted">Upload the data first to see how these change the plan.</span>}
        </div>
      </section>
    </div>
    </fieldset>
  );
}
