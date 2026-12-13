// Ported from ucg-platform@e62f98a5 src/components/session-assignments/SaReviewPanel.tsx — keep in sync by hand
// Changed: Publish card is lineups' own `SaPublishCard` (the iContact export, T4); no `usePlatformRead` / `onReadAgain`, no host-changes card, no account recipients; added the Export card (draft
// download) and `SaEmailPreview`; Badge tones mapped to lineups'; no icons; `.card-title` -> `.sa-title`.
// Review sub-tab (spec §6; Publish is the iContact export card). Shows what would block Publish, the lines that missed
// their day with the contact email, the comparison card, volunteers per session and rotation-split warnings.
import { useMemo, type ComponentProps } from 'react';
import { Badge } from '../ui';
import { priorSessions, scenario, scenarioFromPrior } from '../../lib/session-assignments/compare';
import { sessionLabel } from '../../lib/session-assignments/format';
import { reviewSummary } from '../../lib/session-assignments/review';
import type { SaWorkProps } from './SaAssignPanel';
import { SaDownload } from './SaDownload';
import { SaEmailPreview } from './SaEmailPreview';
import { SaPublishCard } from './SaPublishCard';
import type { SaStoredMeta } from '../../lib/session-assignments/doc-codec';
import { SaEmpty } from './sa-shared';

const ROWS = [['met', 'Met day and time'], ['day', 'Met day only'], ['missed', 'Missed their day'], ['bad', 'Breaks a 2027 rule'], ['none', 'Not placed']] as const;

export function SaReviewPanel({ doc, model, modelError, plan, statuses, synchro, eventName, onError, update, meta, pending, publish }: Pick<SaWorkProps, 'doc' | 'model' | 'modelError' | 'plan' | 'statuses' | 'synchro' | 'onError' | 'update'> & {
  /** The meet's name, for the email preview's subject and the iContact export's names. */
  eventName: string;
  meta: SaStoredMeta;
  /** An edit is waiting to save, or a save is running or failed. */
  pending: boolean;
  publish: ComponentProps<typeof SaPublishCard>['publish'];
}) {
  const r = useMemo(() => (model ? reviewSummary(model, plan, statuses, doc.input, synchro) : null), [model, plan, statuses, doc.input, synchro]);
  const cmp = useMemo(() => {
    if (!model || !doc.prior) return null;
    const sess = priorSessions(model, doc.prior);
    const placed = model.lines.filter((l) => plan.assignments[l.id]?.session != null && sess[l.id].length);
    return {
      tool: scenario(model, plan, (id) => plan.assignments[id]?.session ?? null),
      real: scenarioFromPrior(model, plan, doc.prior),
      same: placed.filter((l) => sess[l.id].includes(plan.assignments[l.id].session as number)).length,
      both: placed.length,
    };
  }, [model, plan, doc.prior]);
  if (!model || !r) return <SaEmpty title="No lines yet" error={modelError} />;
  const blockers = r.blocking.length + r.synchroBlocking.length + r.reservedProblems.length + r.groupTypeProblems.length;
  return (
    <div>
      <div className="sa-stats">
        <div className="sa-stat"><b>{r.counts.met}</b><span>met day and time</span></div>
        <div className="sa-stat"><b>{r.counts.day}</b><span>met day only</span></div>
        <div className="sa-stat"><b>{r.counts.missed}</b><span>missed their day</span></div>
        <div className="sa-stat"><b>{r.counts.none + r.counts.bad}</b><span>not placed or breaking a rule</span></div>
      </div>

      {cmp && (
        <section className="sa-card" aria-labelledby="sa-cmp-title">
          <h3 className="sa-title" id="sa-cmp-title">Compared with {doc.priorName ?? 'the previous year'}</h3>
          <p className="sa-muted">Both columns are judged by this year&apos;s rules and gyms, using this year&apos;s answers. The previous year&apos;s real sessions were made under that year&apos;s rules, so some of their &quot;breaks a rule&quot; are rules that didn&apos;t exist yet.</p>
          <div className="sa-scroll"><table className="sa-table">
            <thead><tr><th>Result</th><th className="num">This tool</th><th className="num">Previous year</th></tr></thead>
            <tbody>{ROWS.map(([k, t]) => <tr key={k}><td>{t}</td><td className="num">{cmp.tool.counts[k]}</td><td className="num">{cmp.real.counts[k]}</td></tr>)}</tbody>
          </table></div>
          <p>{cmp.same} of {cmp.both} lines are in the same session as the previous year.
            {Object.keys(cmp.real.why).length > 0 && ` Previous-year sessions under this year's rules: ${Object.entries(cmp.real.why).map(([k, n]) => `${k} ${n}`).join(' · ')}.`}</p>
          <p className="sa-muted">To see them line by line: Assignments › status filter &quot;Different from comparison&quot;, or &quot;Start from comparison&quot;.</p>
        </section>
      )}

      <div className="sa-grid-2">
        <section className="sa-card sa-blockers" aria-labelledby="sa-block-title">
          <h3 className="sa-title" id="sa-block-title">What would block Publish</h3>
          {blockers === 0 ? <p><Badge tone="ok">Every line is placed and keeps the hard rules</Badge></p> : (
            <>
              {r.reservedProblems.length > 0 && <>
                <p><Badge tone="err">{r.reservedProblems.length} reserved capacity row{r.reservedProblems.length === 1 ? '' : 's'} on a session or gym this event doesn&apos;t have</Badge></p>
                <ul className="sa-list">{r.reservedProblems.map((x) => <li key={x.index}>{x.text}</li>)}</ul>
              </>}
              {r.groupTypeProblems.length > 0 && <>
                <p><Badge tone="err">A grouped gym session has no level group set</Badge></p>
                <ul className="sa-list">{r.groupTypeProblems.map((x, i) => <li key={i}>{x}</li>)}</ul>
              </>}
              {r.synchroBlocking.length > 0 && <p><Badge tone="err">{r.synchroBlocking.length} synchro pair{r.synchroBlocking.length === 1 ? '' : 's'} with no session where both partners are free</Badge></p>}
              {r.blocking.length > 0 && <>
                <p>These must be fixed first ({r.blocking.length}):</p>
                <ul className="sa-list">{r.blocking.map((b) => <li key={b.lineId}>{b.club} {b.label}: {b.text}</li>)}</ul>
              </>}
            </>
          )}
        </section>

        <section className="sa-card" aria-labelledby="sa-missed-title">
          <h3 className="sa-title" id="sa-missed-title">Missed their preferred day ({r.missed.length})</h3>
          <p className="sa-muted">Worth an email before publishing, like the 2026 Teams to Contact sheet. Each team is in a session it can make; under it, why each session it preferred wasn&apos;t used.</p>
          <ul className="sa-list">
            {r.missed.map((x) => <li key={x.lineId}>{x.club} {x.label} → {x.session ? sessionLabel(model, x.session) : 'no session'} · <span className="sa-email">{x.email ?? 'no email'}</span>
              {x.why.map((w, k) => <div key={k} className="sa-whynot">{w}</div>)}</li>)}
            {!r.missed.length && <li className="sa-muted">None</li>}
          </ul>
        </section>
      </div>

      <section className="sa-card" aria-labelledby="sa-mix-title" style={{ marginTop: 14 }}>
        <h3 className="sa-title" id="sa-mix-title">Placed by hand in the other level group&apos;s session ({r.mixed.length})</h3>
        <p className="sa-muted">Allowed: Publish still works. Only you can do this, by picking the session by hand; the tool never mixes the level groups itself.</p>
        <ul className="sa-list">{r.mixed.map((x, k) => <li key={`${x.lineId}:${k}`}>{x.club} {x.label}: {x.text}</li>)}{!r.mixed.length && <li className="sa-muted">None</li>}</ul>
      </section>

      <section className="sa-card" aria-labelledby="sa-export-title">
        <h3 className="sa-title" id="sa-export-title">Export</h3>
        <p className="sa-muted">The draft hand-off for typing into ScoreFlippers: every line with its session, gym, day and start. &quot;DRAFT&quot; is in the file name until the plan is published.</p>
        <SaDownload model={model} plan={plan} onError={onError} />
      </section>

      <SaPublishCard model={model} plan={plan} synchroPicks={doc.synchroPicks} eventName={eventName} sessionsUrl={doc.settings.sessionsUrl ?? ''}
        onSessionsUrl={(v) => update((d) => ({ ...d, settings: { ...d.settings, sessionsUrl: v } }))}
        meta={meta} blockerCount={blockers} pending={pending} publish={publish} onError={onError} />

      <SaEmailPreview model={model} plan={plan} synchroPicks={doc.synchroPicks} eventName={eventName} sessionsUrl={doc.settings.sessionsUrl} />

      <div className="sa-grid-2" style={{ marginTop: 14 }}>
        <section className="sa-card" aria-labelledby="sa-vol-title">
          <h3 className="sa-title" id="sa-vol-title">UCG volunteers per session</h3>
          <p className="sa-muted">Volunteer lines are spread across sessions so the volunteers aren&apos;t all competing at once.</p>
          <div className="sa-scroll"><table className="sa-table">
            <thead><tr><th>Session</th><th className="num">Lines</th><th>Who</th></tr></thead>
            <tbody>{r.volunteers.map((v) => <tr key={v.session}><td>{sessionLabel(model, v.session)}</td><td className="num">{v.lines.length}</td><td>{v.lines.map((x) => `${x.club} ${x.label}`).join('; ') || '-'}</td></tr>)}</tbody>
          </table></div>
        </section>

        <section className="sa-card" aria-labelledby="sa-split-title">
          <h3 className="sa-title" id="sa-split-title">Rotation splits ({r.splits.length})</h3>
          <p className="sa-muted">Over 14 on a MAG apparatus or 12 on a WAG apparatus. Warnings only: the tool never plans the split.</p>
          <ul className="sa-list">{r.splits.map((w, i) => <li key={i}>{w.message}</li>)}{!r.splits.length && <li className="sa-muted">None</li>}</ul>
        </section>
      </div>
    </div>
  );
}
