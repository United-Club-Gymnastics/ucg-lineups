// Copied from ucg-platform@e62f98a5 src/lib/session-assignments/sa-worker-protocol.ts — keep in sync by hand
// Messages between the tab and the assignment worker. Everything is plain JSON, so it crosses the worker boundary as is.
import type { SaInput, SaPlan, SaSettings } from './types';

export interface SaWorkerRequest {
  id: number;
  input: SaInput;
  settings: SaSettings;
  plan: SaPlan;
  seed: number;
  /** Wall-clock budget of the local search, in ms. 0 = greedy pass only. */
  timeMs: number;
}
export type SaWorkerMessage =
  | { id: number; type: 'greedy'; plan: SaPlan } // greedy + level-group patterns + swaps are done; the search is starting
  | { id: number; type: 'done'; plan: SaPlan; before: number; after: number }
  | { id: number; type: 'error'; message: string };
