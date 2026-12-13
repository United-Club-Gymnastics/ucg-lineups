// Copied from ucg-platform@e62f98a5 src/lib/session-assignments/sa-tabs.test.ts — keep in sync by hand
import { describe, expect, it } from 'vitest';
import { SA_TAB_IDS, SA_TAB_LABELS, normalizeSaTabId, resolveSaTab } from '../../../src/lib/session-assignments/sa-tabs';

describe('session assignment sub-tabs', () => {
  it('order and labels: Data, Sessions & gyms, Assignments, Synchro pairs, Gym load, Review', () => {
    expect(SA_TAB_IDS.map((id) => SA_TAB_LABELS[id])).toEqual(['Data', 'Sessions & gyms', 'Assignments', 'Synchro pairs', 'Gym load', 'Review']);
  });
  it('?sa=synchro and a remembered synchro tab resolve; unknown falls back to Data', () => {
    expect(normalizeSaTabId('synchro')).toBe('synchro');
    expect(resolveSaTab(null, normalizeSaTabId('synchro'))).toBe('synchro');
    expect(resolveSaTab(normalizeSaTabId('nope'))).toBe('data');
  });
});
