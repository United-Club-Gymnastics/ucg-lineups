// Ported from ucg-platform@e62f98a5 src/components/session-assignments/SessionAssignmentsTab.tsx — substantially rewritten.
// Admin tab "Session assignments" on the selected meet: loads the meet's document, autosaves edits, and hosts the six sub-tabs.
// T3: derives model / plan / statuses / synchro rows as the platform's tab does, holds the Assignments and Synchro filters (the panels unmount on a
// sub-tab switch) and runs "Assign the rest" in a worker. Dropped: toast (errors show in a banner), `?sa=` deep link, MFA/capability gate.
import { useCallback, useMemo, useState } from 'react';
import { Tabs } from '../ui';
import { SaveIndicator } from '../SaveIndicator';
import { allStatuses } from '../../lib/session-assignments/status';
import { DEFAULT_ASSIGN_FILTERS, fillMissing, rebuild, type SaAssignFilters, type SaDoc } from '../../lib/session-assignments/plan-state';
import { DEFAULT_SYNCHRO_FILTERS, type SaSynchroFilters } from '../../lib/session-assignments/synchro-filter';
import { synchroRows } from '../../lib/session-assignments/review';
import type { SaPlan } from '../../lib/session-assignments/types';
import { normalizeSaTabId, resolveSaTab, SA_TAB_IDS, type SaTabId } from '../../lib/session-assignments/sa-tabs';
import { SA_LABELS } from '../../lib/session-assignments/sa-labels';
import { SaAssignPanel } from './SaAssignPanel';
import { SaDataPanel } from './SaDataPanel';
import { SaLoadPanel } from './SaLoadPanel';
import { SaReviewPanel } from './SaReviewPanel';
import { SaSetupPanel } from './SaSetupPanel';
import { SaSynchroPanel } from './SaSynchroPanel';
import type { ImportReport } from './sa-shared';
import { useSaAssign } from './use-sa-assign';
import { useSaDoc } from './use-sa-doc';
import './session-assignments.css';

const NO_STATUSES = new Map();

const tabKey = (meetId: string) => `ucg-lineups:sa-tab:${meetId}`;
function readStoredTab(meetId: string): SaTabId | null {
  try { return normalizeSaTabId(localStorage.getItem(tabKey(meetId))); } catch { return null; }
}
function storeTab(meetId: string, tab: SaTabId): void {
  try { localStorage.setItem(tabKey(meetId), tab); } catch { /* private mode / quota: not remembered */ }
}

export default function SessionAssignmentsTab({ meetId, meetName = 'UCG Nationals' }: { meetId: string; meetName?: string }) {
  const { doc, meta, loadError, save, notice, dismissNotice, update, retry, publish } = useSaDoc(meetId);
  const [report, setReport] = useState<ImportReport | null>(null);
  const [sub, setSubState] = useState<SaTabId | null>(() => readStoredTab(meetId));
  const active = resolveSaTab(sub);
  const setSub = (t: SaTabId) => { setSubState(t); storeTab(meetId, t); };

  // Assignments filters/search and Synchro filters: held here so they survive a trip to another sub-tab.
  const [assignFilters, setAssignFiltersState] = useState<SaAssignFilters>(DEFAULT_ASSIGN_FILTERS);
  const setAssignFilters = useCallback((patch: Partial<SaAssignFilters>) => setAssignFiltersState((f) => ({ ...f, ...patch })), []);
  const [synchroFilters, setSynchroFiltersState] = useState<SaSynchroFilters>(DEFAULT_SYNCHRO_FILTERS);
  const setSynchroFilters = useCallback((patch: Partial<SaSynchroFilters>) => setSynchroFiltersState((f) => ({ ...f, ...patch })), []);
  const [runError, setRunError] = useState<string | null>(null);

  const input = doc?.input ?? null;
  const settings = doc?.settings ?? null;
  const built = useMemo(() => (input && settings ? rebuild({ input, settings } as SaDoc) : { model: null, error: null }), [input, settings]);

  const model = built.model;
  const plan: SaPlan = useMemo(() => (model && doc ? fillMissing(model, doc.plan) : doc?.plan ?? { assignments: {}, groupTypes: {} }), [model, doc]);
  const statuses = useMemo(() => (model ? allStatuses(model, plan) : NO_STATUSES), [model, plan]);
  const picks = doc?.synchroPicks;
  const synchro = useMemo(() => (model && picks ? synchroRows(model, plan, picks) : []), [model, plan, picks]);

  const edit = useCallback((fn: (p: SaPlan) => SaPlan) => update((d) => ({ ...d, plan: fn(model ? fillMissing(model, d.plan) : d.plan) })), [update, model]);
  const onPlan = useCallback((p: SaPlan) => update((d) => ({ ...d, plan: p })), [update]);
  const onError = useCallback((m: string) => setRunError(m), []);
  const { phase, start, cancel } = useSaAssign(onPlan, onError);
  const busy = phase !== 'idle';

  if (loadError) return <div className="adm-banner err" role="alert">Could not load the session assignments: {loadError}</div>;
  if (!doc) return <p role="status">Loading session assignments…</p>;

  const common = { doc, model, modelError: built.error, update };
  const work = { ...common, plan, statuses, synchro, edit, phase, onAssign: () => { setRunError(null); if (doc.input) start(doc.input, doc.settings, plan); }, onCancel: cancel, filters: assignFilters, setFilters: setAssignFilters, onError };
  return (
    <div className="sa">
      <div className="sa-toolbar">
        <p className="sa-muted" style={{ margin: 0 }}>Session assignments from the ScoreFlippers exports. Only UCG admins can see this: it holds names and contact emails.</p>
      </div>
      <SaveIndicator state={save} onRetry={retry} />
      {notice && (
        <p className="sa-note" role="status">{notice} <button type="button" className="btn ghost small" onClick={dismissNotice}>Dismiss</button></p>
      )}
      <nav aria-label="Session assignments sections" className="adm-tabs">
        <Tabs tabs={SA_TAB_IDS.map((id) => ({ id, label: SA_LABELS[id] }))} active={active} onChange={setSub} pill />
      </nav>
      {runError && (
        <p className="adm-banner err" role="alert">{runError} <button type="button" className="btn ghost small" onClick={() => setRunError(null)}>Dismiss</button></p>
      )}
      {active === 'data' && <SaDataPanel {...common} report={report} setReport={setReport} busy={busy} />}
      {active === 'setup' && <SaSetupPanel {...common} busy={busy} />}
      {active === 'assign' && <SaAssignPanel {...work} />}
      {active === 'synchro' && <SaSynchroPanel doc={doc} model={model} modelError={built.error} update={update} synchro={synchro} busy={busy} filters={synchroFilters} setFilters={setSynchroFilters} />}
      {active === 'load' && <SaLoadPanel model={model} plan={plan} modelError={built.error} />}
      {active === 'review' && <SaReviewPanel doc={doc} model={model} modelError={built.error} plan={plan} statuses={statuses} synchro={synchro} eventName={meetName} onError={onError} update={update}
        meta={meta} pending={save.kind === 'saving' || save.kind === 'error'} publish={publish} />}
    </div>
  );
}
