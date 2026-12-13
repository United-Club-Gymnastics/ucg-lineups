// Copied from ucg-platform@e62f98a5 supabase/functions/_shared/session-assignments/stored-plan.ts — keep in sync by hand
// Shared with the publish-session-assignments edge function (Deno) and src/lib/session-assignments/plan-state.ts: keep this file pure
// (no DOM, no Node, no Deno, no import.meta). The ONE parse of a stored session_assignment_plans row (input / settings / assignments
// jsonb) into the parts the engine needs, so the client and the publish function cannot drift.
import { defaultSettings, withGoldInSilver } from './defaults';
import type { SaInput, SaPlan, SaSettings } from './types';

export type SaSource = 'scoreflippers' | 'platform';

export interface StoredPlanParts { input: Record<string, unknown>; settings: Record<string, unknown>; assignments: Record<string, unknown>; source: SaSource }

export interface ParsedStoredPlan {
  source: SaSource;
  input: SaInput | null;
  settings: SaSettings;
  /** True when the stored settings were missing or malformed and `fallbackSettings` was used instead. */
  settingsFallback: boolean;
  levelMap: Record<string, string>;
  questionMap: Record<string, unknown>;
  prior: Record<string, unknown> | null;
  priorName: string | null;
  plan: SaPlan;
  synchroPicks: Record<string, number>;
}

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

const upgradeSettings = (st: SaSettings): SaSettings => ({ ...st, gyms: withGoldInSilver(st.gyms) });

/** The stored row's parts, with anything missing or malformed falling back to the defaults. */
export function parseStoredPlan(row: StoredPlanParts, fallbackSettings: SaSettings = defaultSettings()): ParsedStoredPlan {
  const s = isObj(row.settings) ? row.settings : {};
  const a = isObj(row.assignments) ? row.assignments : {};
  const inp = isObj(row.input) ? row.input : {};
  const settingsOk = Array.isArray(s.gyms) && Array.isArray(s.sessions) && isObj(s.arrivalTable);
  const settings: SaSettings = settingsOk
    ? upgradeSettings({ ...defaultSettings(), ...(s as unknown as Partial<SaSettings>) })
    : fallbackSettings;
  const hasInput = Array.isArray(inp.athletes) && Array.isArray(inp.clubs);
  return {
    source: row.source,
    input: hasInput ? (inp as unknown as SaInput) : null,
    settings,
    settingsFallback: !settingsOk,
    levelMap: isObj(s.levelMap) ? (s.levelMap as Record<string, string>) : {},
    questionMap: isObj(s.questionMap) ? s.questionMap : {},
    prior: isObj(s.prior) ? s.prior : null,
    priorName: typeof s.priorName === 'string' ? s.priorName : null,
    plan: {
      assignments: isObj(a.lines) ? (a.lines as SaPlan['assignments']) : {},
      groupTypes: isObj(a.groupTypes) ? (a.groupTypes as SaPlan['groupTypes']) : {},
    },
    synchroPicks: isObj(a.synchro) ? (a.synchro as Record<string, number>) : {},
  };
}
