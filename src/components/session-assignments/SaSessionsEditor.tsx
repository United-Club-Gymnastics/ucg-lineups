// Written for ucg-lineups (spec §9a "Sessions & gyms (new here)"). The platform reads sessions from the event; here the admin
// enters them: a table with add / remove / move up-down, and per session the day, start, open stretch and per-gym overrides.
// The logic is in `sessions-editor.ts` (pure, tested); this file only draws it.
import Select from '../Select';
import { DAY_LABELS, TOD_LABELS } from '../../lib/session-assignments/format';
import { sessionTimeOfDay } from '../../lib/session-assignments/lines';
import { hmToText } from '../../lib/session-assignments/time-text';
import { addSession, assignedCount, moveSession, removeSession, reservedCount, setGymTime, updateSession, type SessionsState } from '../../lib/session-assignments/sessions-editor';
import type { SaDay } from '../../lib/session-assignments/types';
import { SaTimeInput } from './SaTimeInput';
import { GymTag, type SaPanelProps } from './sa-shared';

const DAY_OPTIONS: { value: SaDay; label: string }[] = [{ value: 'thu', label: DAY_LABELS.thu }, { value: 'fri', label: DAY_LABELS.fri }];

type Apply = (fn: (st: SessionsState) => SessionsState) => void;

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

export function SaSessionsEditor({ doc, update }: Pick<SaPanelProps, 'doc' | 'update'>) {
  const s = doc.settings;
  const count = s.sessions.length;
  const apply: Apply = (fn) =>
    update((d) => ({ ...d, ...fn({ settings: d.settings, plan: d.plan, synchroPicks: d.synchroPicks }) }));

  const remove = (n: number) => {
    const lines = assignedCount(doc.plan, n);
    const reserved = reservedCount(s, n);
    if (lines > 0 || reserved > 0) {
      const what = [lines > 0 ? `${plural(lines, 'line')} placed in it will become unplaced` : '', reserved > 0 ? `${plural(reserved, 'reserved-capacity row')} for it will be removed` : ''].filter(Boolean).join(', and ');
      if (!window.confirm(`Remove session ${n}? ${what[0].toUpperCase()}${what.slice(1)}. Later sessions move up one number.`)) return;
    }
    apply((st) => removeSession(st, n));
  };

  return (
    <section className="sa-card" aria-labelledby="sa-sess-title">
      <h3 className="sa-title" id="sa-sess-title">Sessions</h3>
      <p className="sa-muted">Session numbers follow the order of this table (1 to {count}). Moving a session takes the lines placed in it along. The open stretch is optional. Open <b>Gym times</b> on a row when one gym starts at a different time.</p>
      <div className="sa-scroll"><table className="sa-table sa-sessions">
        <thead><tr>
          <th scope="col">Session</th><th scope="col">Day</th><th scope="col">Start</th><th scope="col">Open stretch</th><th scope="col">Time of day</th><th scope="col">Order</th><th scope="col"><span className="sr-only">Remove</span></th>
        </tr></thead>
        <tbody>
          {s.sessions.map((x, i) => (
            <SessionRows key={x.number} i={i} count={count}
              session={x} settings={s} apply={apply} onRemove={() => remove(x.number)} />
          ))}
        </tbody>
      </table></div>
      <div className="sa-row" style={{ marginTop: 10 }}>
        <button type="button" className="btn ghost small" onClick={() => apply(addSession)}>Add session</button>
        <span className="sa-muted">Gym colours stay as set in Gyms and caps below.</span>
      </div>
    </section>
  );
}

function SessionRows({ session: x, settings: s, i, count, apply, onRemove }: {
  session: SaPanelProps['doc']['settings']['sessions'][number];
  settings: SaPanelProps['doc']['settings'];
  i: number; count: number; apply: Apply; onRemove: () => void;
}) {
  const n = x.number;
  const setS = (fn: (st: typeof s) => typeof s) => apply((st) => ({ ...st, settings: fn(st.settings) }));
  return (
    <>
      <tr>
        <td><b>{n}</b></td>
        <td>
          <Select size="sm" aria-label={`Day of session ${n}`} value={x.day} options={DAY_OPTIONS}
            onChange={(v) => setS((st) => updateSession(st, n, { day: v as SaDay }))} />
        </td>
        <td><SaTimeInput label={`Start of session ${n}`} value={x.start} onCommit={(hm) => { if (hm) setS((st) => updateSession(st, n, { start: hm })); }} /></td>
        <td><SaTimeInput label={`Open stretch of session ${n}`} value={x.stretch} optional placeholder="none"
          onCommit={(hm) => setS((st) => updateSession(st, n, { stretch: hm }))} /></td>
        <td>{TOD_LABELS[sessionTimeOfDay(x.start, s.timeBands)]}</td>
        <td>
          <div className="sa-row">
            <button type="button" className="btn ghost small" disabled={i === 0} aria-label={`Move session ${n} up`} onClick={() => apply((st) => moveSession(st, n, -1))}>Up</button>
            <button type="button" className="btn ghost small" disabled={i === count - 1} aria-label={`Move session ${n} down`} onClick={() => apply((st) => moveSession(st, n, 1))}>Down</button>
          </div>
        </td>
        <td><button type="button" className="btn ghost small" disabled={count <= 1} aria-label={`Remove session ${n}`} onClick={onRemove}>Remove</button></td>
      </tr>
      <tr className="sa-detail">
        <td colSpan={7}>
          <details>
            <summary>Gym times for session {n}{x.gymTimes && Object.keys(x.gymTimes).length ? ` (${Object.keys(x.gymTimes).length} different)` : ''}</summary>
            <p className="sa-muted">Leave a box empty to use the session&apos;s own time ({hmToText(x.start)}{x.stretch ? `, stretch ${hmToText(x.stretch)}` : ''}).</p>
            <table className="sa-table sa-gymtimes">
              <thead><tr><th scope="col">Gym</th><th scope="col">Start</th><th scope="col">Open stretch</th></tr></thead>
              <tbody>
                {s.gyms.map((g) => (
                  <tr key={g.id}>
                    <td><GymTag colour={g.colour} name={g.name} /></td>
                    <td><SaTimeInput label={`Start for ${g.name} in session ${n}`} value={x.gymTimes?.[g.id]?.start} optional placeholder={hmToText(x.start)}
                      onCommit={(hm) => setS((st) => setGymTime(st, n, g.id, 'start', hm))} /></td>
                    <td><SaTimeInput label={`Open stretch for ${g.name} in session ${n}`} value={x.gymTimes?.[g.id]?.stretch} optional placeholder={x.stretch ? hmToText(x.stretch) : 'none'}
                      onCommit={(hm) => setS((st) => setGymTime(st, n, g.id, 'stretch', hm))} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </details>
        </td>
      </tr>
    </>
  );
}
