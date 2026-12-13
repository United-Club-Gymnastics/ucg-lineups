// Copied from ucg-platform@e62f98a5 src/components/session-assignments/use-sa-assign.ts — keep in sync by hand
// Runs "Assign the rest" in a Web Worker: the greedy pass lands first (applied straight away), then the local search
// improves it for a few seconds ("Improving…", with a Cancel that keeps what is already there).
import { useCallback, useEffect, useRef, useState } from 'react';
import { assignAll } from '../../lib/session-assignments/assign';
import { buildModel } from '../../lib/session-assignments/lines';
import type { SaWorkerMessage } from '../../lib/session-assignments/sa-worker-protocol';
import type { SaInput, SaPlan, SaSettings } from '../../lib/session-assignments/types';

export type AssignPhase = 'idle' | 'assigning' | 'improving';
export const IMPROVE_MS = 5000;

export function useSaAssign(onPlan: (plan: SaPlan) => void, onError: (message: string) => void) {
  const [phase, setPhase] = useState<AssignPhase>('idle');
  const worker = useRef<Worker | null>(null);
  const runId = useRef(0);

  const stop = useCallback(() => {
    worker.current?.terminate();
    worker.current = null;
    runId.current++;
    setPhase('idle');
  }, []);
  useEffect(() => () => { worker.current?.terminate(); }, []);

  const start = useCallback((input: SaInput, settings: SaSettings, plan: SaPlan) => {
    worker.current?.terminate();
    const id = ++runId.current;
    setPhase('assigning');
    if (typeof Worker === 'undefined') {
      // No worker support (old browser / test): the greedy pass on the main thread, no local search.
      try { onPlan(assignAll(buildModel(input, settings), plan)); } catch (e) { onError(e instanceof Error ? e.message : 'The assignment run failed.'); }
      setPhase('idle');
      return;
    }
    const w = new Worker(new URL('../../lib/session-assignments/sa-worker.ts', import.meta.url), { type: 'module' });
    worker.current = w;
    w.onmessage = (e: MessageEvent<SaWorkerMessage>) => {
      const msg = e.data;
      if (msg.id !== runId.current) return;
      if (msg.type === 'greedy') { onPlan(msg.plan); setPhase('improving'); }
      else if (msg.type === 'done') { onPlan(msg.plan); w.terminate(); worker.current = null; setPhase('idle'); }
      else { onError(msg.message); w.terminate(); worker.current = null; setPhase('idle'); }
    };
    w.onerror = () => { onError('The assignment run failed.'); w.terminate(); worker.current = null; setPhase('idle'); };
    w.postMessage({ id, input, settings, plan, seed: 1, timeMs: IMPROVE_MS });
  }, [onPlan, onError]);

  return { phase, start, cancel: stop };
}
