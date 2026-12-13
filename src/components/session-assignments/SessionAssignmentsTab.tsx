// Ported from ucg-platform@e62f98a5 src/components/session-assignments/SessionAssignmentsTab.tsx — substantially rewritten.
// Admin tab "Session assignments" on the selected meet: loads the meet's document, autosaves edits, and hosts the six sub-tabs.
// T2 builds Data and Sessions & gyms; the other four show a placeholder until T3.
import { useMemo, useState } from 'react';
import { Tabs } from '../ui';
import { SaveIndicator } from '../SaveIndicator';
import { rebuild, type SaDoc } from '../../lib/session-assignments/plan-state';
import { normalizeSaTabId, resolveSaTab, SA_TAB_IDS, type SaTabId } from '../../lib/session-assignments/sa-tabs';
import { SA_LABELS } from '../../lib/session-assignments/sa-labels';
import { SaDataPanel } from './SaDataPanel';
import { SaSetupPanel } from './SaSetupPanel';
import type { ImportReport } from './sa-shared';
import { useSaDoc } from './use-sa-doc';
import './session-assignments.css';

const tabKey = (meetId: string) => `ucg-lineups:sa-tab:${meetId}`;
function readStoredTab(meetId: string): SaTabId | null {
  try { return normalizeSaTabId(localStorage.getItem(tabKey(meetId))); } catch { return null; }
}
function storeTab(meetId: string, tab: SaTabId): void {
  try { localStorage.setItem(tabKey(meetId), tab); } catch { /* private mode / quota: not remembered */ }
}

export default function SessionAssignmentsTab({ meetId }: { meetId: string }) {
  const { doc, loadError, save, notice, dismissNotice, update, retry } = useSaDoc(meetId);
  const [report, setReport] = useState<ImportReport | null>(null);
  const [sub, setSubState] = useState<SaTabId | null>(() => readStoredTab(meetId));
  const active = resolveSaTab(sub);
  const setSub = (t: SaTabId) => { setSubState(t); storeTab(meetId, t); };

  const input = doc?.input ?? null;
  const settings = doc?.settings ?? null;
  const built = useMemo(() => (input && settings ? rebuild({ input, settings } as SaDoc) : { model: null, error: null }), [input, settings]);

  if (loadError) return <div className="adm-banner err" role="alert">Could not load the session assignments: {loadError}</div>;
  if (!doc) return <p role="status">Loading session assignments…</p>;

  const common = { doc, model: built.model, modelError: built.error, update };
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
      {active === 'data' && <SaDataPanel {...common} report={report} setReport={setReport} />}
      {active === 'setup' && <SaSetupPanel {...common} />}
      {active !== 'data' && active !== 'setup' && (
        <section className="sa-card" aria-labelledby="sa-soon-title">
          <h3 className="sa-title" id="sa-soon-title">{SA_LABELS[active]}</h3>
          <p className="sa-muted">This screen is not built yet. Data and Sessions &amp; gyms already save with the meet.</p>
        </section>
      )}
    </div>
  );
}
