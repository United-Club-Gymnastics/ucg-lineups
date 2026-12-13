// Copied from ucg-platform@e62f98a5 src/lib/session-assignments/sa-tabs.ts — keep in sync by hand
// Sub-tabs of Competition Setup > Session assignments. `?tab=setup&setup=assignments&sa=<id>` deep-links one (address-bar
// decision 2026-11-01); the last one used is remembered per event, same idiom as `finals-tabs.ts`.
export type SaTabId = 'data' | 'setup' | 'assign' | 'synchro' | 'load' | 'review';

export const SA_TAB_IDS: SaTabId[] = ['data', 'setup', 'assign', 'synchro', 'load', 'review'];

export const SA_TAB_LABELS: Record<SaTabId, string> = {
  data: 'Data',
  setup: 'Sessions & gyms',
  assign: 'Assignments',
  synchro: 'Synchro pairs',
  load: 'Gym load',
  review: 'Review',
};

export function normalizeSaTabId(raw: string | null | undefined): SaTabId | null {
  return SA_TAB_IDS.find((id) => id === raw) ?? null;
}

/** The tab to show: the first candidate that is a known tab, else Data. */
export function resolveSaTab(...candidates: (SaTabId | null | undefined)[]): SaTabId {
  for (const c of candidates) if (c && SA_TAB_IDS.includes(c)) return c;
  return SA_TAB_IDS[0];
}
