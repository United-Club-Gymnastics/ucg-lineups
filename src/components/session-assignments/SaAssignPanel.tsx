// Ported from ucg-platform@e62f98a5 src/components/session-assignments/SaAssignPanel.tsx — keep in sync by hand
// Changed: styled `Select` for the filters and the per-line session; Badge tones mapped to lineups' (good->ok, attention->warn, urgent->err,
// neutral/label->info); no toast (errors go to `onError`), no icons, no host badge; the download is `SaDownload` (with a session filter).
// Assignments sub-tab (spec §6): the working table. Two-line rows (prototype A, Julia 2026-11-11) so it fits without a
// sideways scroll at 1280: the edits (session, can make, volunteer) stay in the row and the read-only facts open in a
// Details row; tags in the Details column say what is inside. Below ~720px of panel width each line stacks as a card.
// Hand-set sessions and edited "can make" lists are yellow (--gold-100 with --ink text).
import { Fragment, useDeferredValue, useMemo, useState } from 'react';
import { Badge } from '../ui';
import Select from '../Select';
import { type SaModel, type SaPlan, type SaStatus } from '../../lib/session-assignments/types';
import { SaSplitDialog } from './SaSplitDialog';
import { splitBaseLabel } from '../../lib/session-assignments/lines';
import { sessionLabel, sessionOption, sessionShort } from '../../lib/session-assignments/format';
import {
  clearAutomatic, filterCounts, filterLines, mergePartBack, moveAthletesToPart, resetAvailable, setLineSession, setVolunteer, startFromComparison, toggleAvailable,
  STATUS_FILTER_LABELS, differsFromPrior, type SaAssignFilters, type SaStatusFilter,
} from '../../lib/session-assignments/plan-state';
import { priorSessions } from '../../lib/session-assignments/compare';
import type { SaSynchroRow } from '../../lib/session-assignments/review';
import { chipStates, requestMatch } from '../../lib/session-assignments/request-chips';
import { moreReasons, rowTags, surveyLines } from '../../lib/session-assignments/row-details';
import { SaDownload } from './SaDownload';
import { GymTag, SaEmpty, type SaPanelProps } from './sa-shared';
import type { AssignPhase } from './use-sa-assign';

export interface SaWorkProps extends SaPanelProps {
  model: SaModel | null;
  plan: SaPlan;
  statuses: Map<string, SaStatus>;
  synchro: SaSynchroRow[];
  edit: (fn: (plan: SaPlan) => SaPlan) => void;
  phase: AssignPhase;
  onAssign: () => void;
  onCancel: () => void;
  /** Filters + search live in the tab container so they survive a switch to another sub-tab (this panel unmounts). */
  filters: SaAssignFilters;
  setFilters: (patch: Partial<SaAssignFilters>) => void;
  /** Shows a message when the download (or a run) fails. */
  onError: (message: string) => void;
}

const GROUPING_LABELS = { none: 'No preference', day: 'Day first', separate: 'Keep teams apart' } as const;
const PAGE = 100;

function statusTone(k: SaStatus['kind']): 'ok' | 'warn' | 'err' {
  return k === 'met' ? 'ok' : k === 'day' ? 'warn' : 'err';
}

export function SaAssignPanel(p: SaWorkProps) {
  const { doc, model, plan, statuses, edit, update, phase, onAssign, onCancel, filters, setFilters, onError } = p;
  const { gym, status, session, query } = filters;
  // "Show more" is per visit to this panel: coming back to a filtered list starts at the first page again.
  const [limit, setLimit] = useState(PAGE);
  // Which lines have their Details row open (per visit, like `limit`); "Open all" overrides it.
  const [open, setOpen] = useState<Set<string>>(() => new Set());
  const [allOpen, setAllOpen] = useState(false);
  // The line whose Split… dialog is open (by id).
  const [splitting, setSplitting] = useState<string | null>(null);
  const q = useDeferredValue(query);
  const priorSess = useMemo(() => (model && doc.prior ? priorSessions(model, doc.prior) : null), [model, doc.prior]);
  const shown = useMemo(() => (model ? filterLines({ model, plan, statuses, priorSess, gym, status, session, query: q }) : []), [model, plan, statuses, priorSess, gym, status, session, q]);
  const counts = useMemo(() => (model ? filterCounts(model, plan, statuses, priorSess) : null), [model, plan, statuses, priorSess]);
  const partners = useMemo(() => {
    const out = new Map<number, string[]>();
    model?.pairs.forEach((pr) => {
      if (pr.lineA >= 0 && pr.lineB >= 0) {
        out.set(pr.lineA, [...(out.get(pr.lineA) ?? []), model.lines[pr.lineB].club]);
        out.set(pr.lineB, [...(out.get(pr.lineB) ?? []), model.lines[pr.lineA].club]);
      }
    });
    return out;
  }, [model]);

  const toggleOpen = (id: string) => {
    if (allOpen) { setAllOpen(false); setOpen(new Set(shown.map((x) => model?.lines[x].id ?? '').filter((x) => x !== id))); return; }
    setOpen((cur) => { const next = new Set(cur); if (next.has(id)) next.delete(id); else next.add(id); return next; });
  };

  if (!model) {
    return <SaEmpty title="No lines yet" error={p.modelError} />;
  }
  const placed = model.lines.filter((l) => plan.assignments[l.id]?.session != null).length;
  const busy = phase !== 'idle';
  const visible = shown.slice(0, limit);
  const statusOptions = (Object.keys(STATUS_FILTER_LABELS) as SaStatusFilter[]).filter((k) => k !== 'moved' || doc.prior);

  return (
    <div>
      <div className="sa-toolbar">
        <div className="sa-row">
          <Select aria-label="Filter by gym" value={gym} onChange={(v) => { setFilters({ gym: v }); setLimit(PAGE); }}
            options={[{ value: 'all', label: 'All gyms' }, ...model.settings.gyms.map((g) => ({ value: g.id, label: g.name }))]} />
          <Select aria-label="Filter by session" value={String(session)} onChange={(v) => { setFilters({ session: v === 'all' || v === 'none' ? v : Number(v) }); setLimit(PAGE); }}
            options={[{ value: 'all', label: 'All sessions' }, ...model.settings.sessions.map((s) => ({ value: String(s.number), label: sessionOption(s) })), { value: 'none', label: 'Not placed' }]} />
          <Select aria-label="Filter by status" value={status} onChange={(v) => { setFilters({ status: v as SaStatusFilter }); setLimit(PAGE); }}
            options={statusOptions.map((k) => ({ value: k, label: `${STATUS_FILTER_LABELS[k]}${counts ? ` (${counts[k]})` : ''}` }))} />
          <input className="input" type="search" placeholder="Search club, level or notes" aria-label="Search club, level or notes" value={query} onChange={(e) => { setFilters({ query: e.target.value }); setLimit(PAGE); }} />
          <span className="sa-muted" role="status">{placed} of {model.lines.length} placed · showing {shown.length}</span>
        </div>
        <div className="sa-row">
          <button type="button" className="btn ghost" aria-pressed={allOpen} onClick={() => { setAllOpen((v) => !v); setOpen(new Set()); }}>{allOpen ? 'Close all details' : 'Open all details'}</button>
          {doc.prior && <button type="button" className="btn ghost" disabled={busy} onClick={() => edit((pl) => startFromComparison(pl, model, doc.prior!))}>Start from comparison</button>}
          <button type="button" className="btn ghost" disabled={busy} onClick={() => edit(clearAutomatic)}>Clear automatic picks</button>
          <SaDownload model={model} plan={plan} onError={onError} disabled={busy} />
          {phase === 'improving' && <button type="button" className="btn ghost" onClick={onCancel}>Stop improving</button>}
          <button type="button" className="btn primary" disabled={busy} onClick={onAssign}>{phase === 'assigning' ? 'Assigning…' : 'Assign the rest'}</button>
        </div>
      </div>
      {busy && <p className="sa-note" role="status">{phase === 'assigning' ? 'Placing the lines…' : 'Improving the plan (up to 5 seconds). You can stop at any time and keep what is here.'}</p>}
      <p className="sa-muted">
        <span className="sa-hand-key">Yellow</span> = changed by hand (the tool keeps it). Request chips: click one to switch whether they can make that session (a dashed outline marks chips changed by hand); hatching marks the day (one diagonal) or day and time (cross-hatch) they asked for; a yellow ring is the session they are in. Details shows a line’s survey answers, notes, shared athletes and routines.
        Hard rules: never before they arrive, never two places at once, gym caps, the level group a gym runs in that session.
      </p>

      <div className="sa-legend" aria-label="Request chips key">
        <span className="sa-legend-item"><span className="sa-chip can" aria-hidden="true" />Can make</span>
        <span className="sa-legend-item"><span className="sa-chip" aria-hidden="true" />Can’t make</span>
        <span className="sa-legend-item"><span className="sa-chip can day" aria-hidden="true" />Preferred day</span>
        <span className="sa-legend-item"><span className="sa-chip can time" aria-hidden="true" />Preferred day and time</span>
        <span className="sa-legend-item"><span className="sa-chip can assigned" aria-hidden="true" />Assigned</span>
      </div>

      <div className="sa-assign">
        <div className="sa-scroll" tabIndex={0} role="region" aria-label="Session assignments table">
          <table className="sa-table sa-rows">
            <thead>
              <tr>
                <th>Club / line · gym</th><th>Session{doc.prior ? ' · last year' : ''}</th><th>Status</th><th>Request · volunteer</th><th>Details</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((i) => {
                const l = model.lines[i];
                const a = plan.assignments[l.id];
                const st = statuses.get(l.id);
                const gymDef = model.settings.gyms[l.gymIndex];
                const avail = a.available ?? Array.from({ length: model.sessionCount - model.earliest[i] + 1 }, (_, k) => model.earliest[i] + k);
                const prior = priorSess?.[l.id] ?? [];
                const group = l.groupId ? gymDef.groups?.find((g) => g.id === l.groupId)?.name : null;
                const syn = partners.get(i) ?? [];
                // the other parts of a split line are in `conflicts` (never one session) but are not "shared athletes"
                const shares = l.split ? l.conflicts.filter((j) => model.lines[j].split?.key !== l.split?.key) : l.conflicts;
                const otherPartSessions = new Set(l.split ? model.lines.filter((x) => x.split?.key === l.split?.key && x.id !== l.id).map((x) => plan.assignments[x.id]?.session ?? null) : []);
                const canSplit = l.discipline === 'TNT' && !l.independent && (l.split ? l.athletes.length >= 1 : l.athletes.length >= 2);
                const tags = [...rowTags({ volunteer: a.volunteer, notes: l.notes, answers: l.answers, conflicts: shares.length, synchroPartners: syn.length, grouping: l.grouping }), ...(l.split ? [`Split: ${l.split.parts} parts`] : [])];
                const first = st?.problems?.[0] ?? null;
                const firstWarn = first ? null : st?.warnings?.[0] ?? null;
                const more = moreReasons(st);
                const isOpen = allOpen || open.has(l.id);
                const survey = surveyLines(l.answers);
                const detailId = `sa-detail-${i}`;
                return (
                  <Fragment key={l.id}>
                    <tr className={isOpen ? 'sa-open' : undefined}>
                      <td className="sa-c-club">
                        <b>{l.club}</b> {l.independent && <Badge tone="info">Independent</Badge>}
                        <div className="sa-muted">{l.split ? splitBaseLabel(l.label) : l.label}{l.merged ? ' · merged' : ''}{l.split && <> <span className="sa-tag">part {l.split.part} of {l.split.parts}</span></>}</div>
                        <div className="sa-sub"><GymTag colour={gymDef.colour} name={gymDef.name} sub={group} /></div>
                        {l.split && (
                          <ul className="sa-names" aria-label={`Athletes in ${l.club} ${l.label}`}>
                            {l.athletes.map((at) => <li key={at.personKey}>{at.name} <span className="sa-lv">· {model.settings.levelNames?.[at.levelId] ?? at.levelId}</span></li>)}
                          </ul>
                        )}
                      </td>
                      <td className={`sa-c-session${a.manual ? ' sa-hand' : ''}`}>
                        <Select size="sm" disabled={busy} aria-label={`Session for ${l.club} ${l.label}`} value={a.session === null || a.session === undefined ? '' : String(a.session)} onChange={(v) => edit((pl) => setLineSession(pl, l.id, v ? Number(v) : null))}
                          options={[{ value: '', label: '-' }, ...model.settings.sessions.map((s) => {
                            const taken = otherPartSessions.has(s.number);
                            return { value: String(s.number), label: `${sessionShort(s)}${taken ? ' (other part)' : ''}`, disabled: taken };
                          })]} />
                        {doc.prior && (
                          <div className="sa-sub">
                            {prior.length ? `Last year ${prior.join(', ')}` : 'Not in last year’s file'}{' '}
                            {a.session !== null && prior.length > 0 && (differsFromPrior(plan, priorSess, l.id) ? <Badge tone="info">Moved</Badge> : <Badge tone="ok">Same</Badge>)}
                          </div>
                        )}
                      </td>
                      <td className="sa-c-status">
                        {st && <Badge tone={statusTone(st.kind)}>{st.label}</Badge>}
                        {first && <div className="sa-why">{first}</div>}
                        {firstWarn && <div className="sa-why"><Badge tone="warn">Check</Badge> {firstWarn}</div>}
                        {more > 0 && <div className="sa-whynot">+ {more} more in Details</div>}
                      </td>
                      <td className="sa-c-make">
                        <div className={`sa-chips${a.available ? ' edited' : ''}`}>
                          {model.settings.sessions.map((s) => {
                            const can = avail.includes(s.number);
                            const match = requestMatch(model, l, s.number);
                            const here = a.session === s.number;
                            return (
                              <button key={s.number} type="button" disabled={busy} aria-pressed={can} title={sessionLabel(model, s.number)}
                                className={`sa-chip${can ? ' can' : ''}${match === 'both' ? ' time' : match === 'day' ? ' day' : ''}${here ? ' assigned' : ''}`}
                                aria-label={`Session ${s.number} for ${l.club} ${l.label}: ${chipStates(can, match, here)}`}
                                onClick={() => edit((pl) => toggleAvailable(pl, model, l.id, s.number))}><span className="sa-chip-n">{s.number}</span></button>
                            );
                          })}
                        </div>
                        {a.available && <button type="button" className="btn quiet small" disabled={busy} onClick={() => edit((pl) => resetAvailable(pl, l.id))}>Reset</button>}
                        <label className="sa-vol">
                          <input type="checkbox" disabled={busy} checked={a.volunteer} aria-label={`UCG volunteer on ${l.club} ${l.label}`} onChange={(e) => edit((pl) => setVolunteer(pl, l.id, e.target.checked))} />
                          UCG volunteer
                        </label>
                      </td>
                      <td className="sa-c-details">
                        <button type="button" className="sa-open-btn" aria-expanded={isOpen} aria-controls={isOpen ? detailId : undefined} onClick={() => toggleOpen(l.id)}>
                          {isOpen ? 'Hide' : 'Details'} <span aria-hidden="true">{isOpen ? '▴' : '▾'}</span><span className="sr-only">{isOpen ? ' details' : ''} for {l.club} {l.label}</span>
                        </button>
                        {tags.length > 0 && <div className="sa-tags">{tags.map((t) => <span key={t} className="sa-tag">{t}</span>)}</div>}
                        {(canSplit || (l.split && l.split.part > 1)) && (
                          <div className="sa-acts">
                            {canSplit && <button type="button" className="btn small" disabled={busy} aria-label={`${l.split ? 'Move athletes in' : 'Split'} ${l.club} ${l.label}`} onClick={() => setSplitting(l.id)}>{l.split ? 'Move athletes…' : 'Split…'}</button>}
                            {l.split && l.split.part > 1 && <button type="button" className="btn small" disabled={busy} aria-label={`Merge back ${l.club} ${l.label}`} onClick={() => update((d) => mergePartBack(d, model, l.id))}>Merge back</button>}
                          </div>
                        )}
                      </td>
                    </tr>
                    {isOpen && (
                      <tr className="sa-detail" id={detailId}>
                        <td colSpan={5}>
                          <div className="sa-dgrid">
                            <div>
                              <div className="sa-dk">Status, in full</div>
                              {st && <Badge tone={statusTone(st.kind)}>{st.label}</Badge>}
                              {st?.problems?.map((x, k) => <div key={k} className="sa-why">{x}</div>)}
                              {st?.warnings?.map((x, k) => <div key={`w${k}`} className="sa-why"><Badge tone="warn">Check</Badge> {x}</div>)}
                              {st?.notes?.map((x, k) => <div key={`n${k}`} className="sa-whynot">{x}</div>)}
                            </div>
                            <div>
                              <div className="sa-dk">Survey answers</div>
                              {survey ? (
                                <>
                                  <div><b>Arrives:</b> {survey.arrives}</div>
                                  <div><b>Prefers:</b> {survey.prefers}</div>
                                </>
                              ) : <Badge tone="warn">No answers</Badge>}
                              <div><b>Grouping:</b> {GROUPING_LABELS[l.grouping]}</div>
                            </div>
                            <div>
                              <div className="sa-dk">Notes from the club</div>
                              <div className="sa-notes">{l.notes || <span className="sa-muted">-</span>}</div>
                            </div>
                            <div>
                              <div className="sa-dk">Shares athletes with</div>
                              {shares.length ? shares.map((j) => { const n = plan.assignments[model.lines[j].id]?.session; return n ? `${model.lines[j].label} · Session ${n}` : model.lines[j].label; }).join('; ') : <span className="sa-muted">-</span>}
                              {syn.length ? <div><Badge tone="info">Synchro</Badge> with {syn.join(', ')}</div> : null}
                            </div>
                            <div>
                              <div className="sa-dk">Routines</div>
                              <div className="num-inline">{gymDef.apparatus.map((ap) => `${ap} ${l.counts[ap] ?? 0}`).join(' · ')}</div>
                            </div>
                          </div>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
              {!shown.length && <tr><td colSpan={5} className="sa-muted">No lines match.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
      {splitting && model.lineIndex.has(splitting) && (
        <SaSplitDialog model={model} line={model.lines[model.lineIndex.get(splitting) as number]} onClose={() => setSplitting(null)}
          onMove={(keys, target) => { update((d) => moveAthletesToPart(d, model, splitting, keys, target)); setSplitting(null); }} />
      )}
      {shown.length > visible.length && (
        <div className="sa-row" style={{ marginTop: 8 }}>
          <button type="button" className="btn ghost small" onClick={() => setLimit((n) => n + PAGE)}>Show {Math.min(PAGE, shown.length - visible.length)} more</button>
          <button type="button" className="btn quiet small" onClick={() => setLimit(shown.length)}>Show all {shown.length}</button>
          <span className="sa-muted">Showing {visible.length} of {shown.length}</span>
        </div>
      )}
    </div>
  );
}
