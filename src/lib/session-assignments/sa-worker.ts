// Copied from ucg-platform@e62f98a5 src/lib/session-assignments/sa-worker.ts — keep in sync by hand
// Web Worker: the greedy pass, then the local search (spec §4), off the main thread so the page stays responsive.
// Started with `new Worker(new URL('./sa-worker.ts', import.meta.url), { type: 'module' })`.
import { assignAll, localSearch } from './assign';
import { buildModel } from './lines';
import type { SaWorkerMessage, SaWorkerRequest } from './sa-worker-protocol';

const ctx = self as unknown as { postMessage(m: SaWorkerMessage): void; onmessage: ((e: MessageEvent<SaWorkerRequest>) => void) | null };

ctx.onmessage = (e) => {
  const { id, input, settings, plan, seed, timeMs } = e.data;
  try {
    const m = buildModel(input, settings);
    const first = assignAll(m, plan);
    ctx.postMessage({ id, type: 'greedy', plan: first });
    if (timeMs <= 0) { ctx.postMessage({ id, type: 'done', plan: first, before: 0, after: 0 }); return; }
    const r = localSearch(m, first, { seed, timeMs });
    ctx.postMessage({ id, type: 'done', plan: r.plan, before: r.before, after: r.after });
  } catch (err) {
    ctx.postMessage({ id, type: 'error', message: err instanceof Error ? err.message : 'The assignment run failed.' });
  }
};
