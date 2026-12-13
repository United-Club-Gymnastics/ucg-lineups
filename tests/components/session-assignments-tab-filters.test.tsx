// Ported from ucg-platform@e62f98a5 tests/components/session-assignments-tab-filters.test.tsx — keep in sync by hand
// Changed: the tab loads through the mocked sa-store (as session-assignments-tab.test.tsx does); styled `Select`s.
//
// Julia 2026-11-04: the Assignments filters and search must survive a trip to another sub-tab (the panel unmounts).
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { loadFixture2026 } from '../../src/lib/session-assignments/__fixtures__/load';
import { defaultSettings } from '../../src/lib/session-assignments/defaults';
import { ALL_PART_KEYS, encodeParts } from '../../src/lib/session-assignments/doc-codec';
import { emptyDoc } from '../../src/lib/session-assignments/plan-state';
import { choose } from '../helpers/select';

const fb = vi.hoisted(() => ({ db: {}, auth: { currentUser: { email: 'me@unitedclubgymnastics.org' } } }));
vi.mock('../../src/lib/firebase', () => fb);
const store = vi.hoisted(() => ({ loadSaDoc: vi.fn(), saveSaFields: vi.fn() }));
vi.mock('../../src/lib/data/sa-store', () => store);

import SessionAssignmentsTab from '../../src/components/session-assignments/SessionAssignmentsTab';

const fx = loadFixture2026();

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  localStorage.setItem('ucg-lineups:sa-tab:m1', 'assign');
  const doc = { ...emptyDoc(defaultSettings()), input: fx.input };
  store.loadSaDoc.mockResolvedValue({ ...encodeParts(doc, ALL_PART_KEYS), v: 1, status: 'draft', updatedAt: 'T1', updatedBy: 'x@unitedclubgymnastics.org' });
  store.saveSaFields.mockResolvedValue({ ok: true, updatedAt: 'T2' });
});

describe('Session assignments tab', () => {
  it('keeps the Assignments filters and search after Review and back', async () => {
    const user = userEvent.setup();
    render(<SessionAssignmentsTab meetId="m1" />);
    await screen.findByRole('combobox', { name: 'Filter by gym' });
    await choose(user, screen.getByRole('combobox', { name: 'Filter by gym' }), 'purple');
    await choose(user, screen.getByRole('combobox', { name: 'Filter by session' }), '3');
    await user.type(screen.getByLabelText('Search club, level or notes'), 'zzz');
    await user.click(screen.getByRole('button', { name: 'Review & export' }));
    expect(screen.queryByRole('combobox', { name: 'Filter by gym' })).toBeNull(); // the panel really unmounted
    await user.click(screen.getByRole('button', { name: 'Assignments' }));
    expect(screen.getByRole('combobox', { name: 'Filter by gym' })).toHaveTextContent(/purple/i);
    expect(screen.getByRole('combobox', { name: 'Filter by session' })).toHaveTextContent(/^3|Session 3/);
    expect(screen.getByLabelText('Search club, level or notes')).toHaveValue('zzz');
  });

  it('with no upload, Assignments, Synchro, Gym load and Review all say to upload the files on the Data tab first', async () => {
    store.loadSaDoc.mockResolvedValue(null);
    const user = userEvent.setup();
    render(<SessionAssignmentsTab meetId="m1" />);
    for (const tab of ['Assignments', 'Synchro', 'Gym load', 'Review & export']) {
      await user.click(await screen.findByRole('button', { name: tab }));
      expect(screen.getByText('Upload the ScoreFlippers files on the Data tab first.')).toBeInTheDocument();
    }
  });
});
