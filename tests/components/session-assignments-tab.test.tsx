import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { loadFixture2026 } from '../../src/lib/session-assignments/__fixtures__/load';
import { defaultSettings } from '../../src/lib/session-assignments/defaults';
import { ALL_PART_KEYS, encodeParts } from '../../src/lib/session-assignments/doc-codec';
import { buildModel } from '../../src/lib/session-assignments/lines';
import { emptyDoc } from '../../src/lib/session-assignments/plan-state';
import { emptyPlan } from '../../src/lib/session-assignments/rules';
import { choose } from '../helpers/select';

const fb = vi.hoisted(() => ({ db: {}, auth: { currentUser: { email: 'me@unitedclubgymnastics.org' } } }));
vi.mock('../../src/lib/firebase', () => fb);
const store = vi.hoisted(() => ({ loadSaDoc: vi.fn(), saveSaFields: vi.fn() }));
vi.mock('../../src/lib/data/sa-store', () => store);

import SessionAssignmentsTab from '../../src/components/session-assignments/SessionAssignmentsTab';

const fx = loadFixture2026();
/** A stored document: the fixture input and a plan with line 0 placed in session 3. */
function storedFixture() {
  const m = buildModel(fx.input, defaultSettings());
  const plan = emptyPlan(m);
  plan.assignments[m.lines[0].id] = { ...plan.assignments[m.lines[0].id], session: 3, manual: true };
  const doc = { ...emptyDoc(), input: fx.input, plan };
  return { ...encodeParts(doc, ALL_PART_KEYS), v: 1, status: 'draft', updatedAt: 'T1', updatedBy: 'x@unitedclubgymnastics.org' };
}

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  store.loadSaDoc.mockResolvedValue(null);
  store.saveSaFields.mockResolvedValue({ ok: true, updatedAt: 'T2' });
});

const sessionRows = () => screen.getAllByRole('row').filter((r) => within(r).queryByLabelText(/^Day of session/));

describe('Session assignments tab', () => {
  it('shows the six sub-tabs, with Data first, and Gym load asks for the upload when there is none', async () => {
    const user = userEvent.setup();
    render(<SessionAssignmentsTab meetId="m1" />);
    await screen.findByRole('heading', { name: 'Upload ScoreFlippers exports' });
    for (const name of ['Data', 'Sessions & gyms', 'Assignments', 'Synchro', 'Gym load', 'Review & export']) expect(screen.getByRole('button', { name })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Gym load' }));
    expect(screen.getByText('Upload the ScoreFlippers files on the Data tab first.')).toBeInTheDocument();
    expect(localStorage.getItem('ucg-lineups:sa-tab:m1')).toBe('load');
  });

  it('remembers the sub-tab per meet', async () => {
    localStorage.setItem('ucg-lineups:sa-tab:m1', 'setup');
    render(<SessionAssignmentsTab meetId="m1" />);
    expect(await screen.findByRole('heading', { name: 'Sessions' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Upload ScoreFlippers exports' })).not.toBeInTheDocument();
  });

  it('renders the Data panel for a stored plan: counts, no platform card', async () => {
    store.loadSaDoc.mockResolvedValue(storedFixture());
    render(<SessionAssignmentsTab meetId="m1" />);
    expect(await screen.findByRole('heading', { name: 'What the upload found' })).toBeInTheDocument();
    expect(screen.getByText('synchro pairs')).toBeInTheDocument();
    expect(screen.getByLabelText('Previous-year assignments file')).toBeInTheDocument();
    expect(screen.queryByText(/platform registrations/i)).not.toBeInTheDocument();
    expect(screen.getByText('Rebuild from these files')).toBeInTheDocument();
  });

  it('renders Sessions & gyms from the defaults: six sessions, gyms, arrival table, reserved', async () => {
    localStorage.setItem('ucg-lineups:sa-tab:m1', 'setup');
    render(<SessionAssignmentsTab meetId="m1" />);
    await screen.findByRole('heading', { name: 'Sessions' });
    expect(sessionRows()).toHaveLength(6);
    expect(screen.getByLabelText('Start of session 1')).toHaveValue('7:30 AM');
    expect(screen.getByLabelText('Start of session 6')).toHaveValue('5:30 PM');
    expect(screen.getByRole('heading', { name: 'Gyms and caps' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Reserved capacity' })).toBeInTheDocument();
    expect(screen.getByLabelText('Cap for Orange')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /Arrival/ })).toBeInTheDocument();
  });

  it('autosaves an edit: the first save writes every part, with the loaded updatedAt (null: none yet)', async () => {
    localStorage.setItem('ucg-lineups:sa-tab:m1', 'setup');
    const user = userEvent.setup();
    render(<SessionAssignmentsTab meetId="m1" />);
    await screen.findByRole('heading', { name: 'Sessions' });
    await user.click(screen.getByRole('button', { name: 'Add session' }));
    expect(sessionRows()).toHaveLength(7);
    expect(await screen.findByText('Saving…')).toBeInTheDocument();
    await waitFor(() => expect(store.saveSaFields).toHaveBeenCalledTimes(1), { timeout: 4000 });
    const [, meetId, fields, expected, by] = store.saveSaFields.mock.calls[0];
    expect(meetId).toBe('m1');
    expect(expected).toBeNull();
    expect(by).toBe('me@unitedclubgymnastics.org');
    expect(Object.keys(fields).sort()).toEqual([...ALL_PART_KEYS, 'priorName'].sort());
    expect(JSON.parse(fields.settings).sessions).toHaveLength(7);
    expect(await screen.findByText(/^Saved/)).toBeInTheDocument();
  });

  it('a later save writes only what changed and carries the new updatedAt', async () => {
    localStorage.setItem('ucg-lineups:sa-tab:m1', 'setup');
    const user = userEvent.setup();
    render(<SessionAssignmentsTab meetId="m1" />);
    await screen.findByRole('heading', { name: 'Sessions' });
    await user.click(screen.getByRole('button', { name: 'Add session' }));
    await waitFor(() => expect(store.saveSaFields).toHaveBeenCalledTimes(1), { timeout: 4000 });
    await screen.findByText(/^Saved/);
    await user.click(screen.getByRole('button', { name: 'Add session' }));
    await waitFor(() => expect(store.saveSaFields).toHaveBeenCalledTimes(2), { timeout: 4000 });
    const [, , fields, expected] = store.saveSaFields.mock.calls[1];
    expect(expected).toBe('T2');
    expect(Object.keys(fields)).toEqual(['settings']);
  });

  it('shows the error and Try again when a save fails', async () => {
    localStorage.setItem('ucg-lineups:sa-tab:m1', 'setup');
    store.saveSaFields.mockRejectedValueOnce(new Error('offline'));
    const user = userEvent.setup();
    render(<SessionAssignmentsTab meetId="m1" />);
    await screen.findByRole('heading', { name: 'Sessions' });
    await user.click(screen.getByRole('button', { name: 'Add session' }));
    expect(await screen.findByText(/did not save: offline/, undefined, { timeout: 4000 })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText(/^Saved/)).toBeInTheDocument();
    expect(store.saveSaFields).toHaveBeenCalledTimes(2);
  });

  it('a stale save reloads the document and says who saved', async () => {
    localStorage.setItem('ucg-lineups:sa-tab:m1', 'setup');
    store.saveSaFields.mockResolvedValueOnce({ ok: false, conflict: true, updatedBy: 'nate@unitedclubgymnastics.org' });
    const user = userEvent.setup();
    render(<SessionAssignmentsTab meetId="m1" />);
    await screen.findByRole('heading', { name: 'Sessions' });
    await user.click(screen.getByRole('button', { name: 'Add session' }));
    expect(await screen.findByText(/nate@unitedclubgymnastics.org saved changes; reloaded/, undefined, { timeout: 4000 })).toBeInTheDocument();
    expect(store.loadSaDoc).toHaveBeenCalledTimes(2);
    expect(sessionRows()).toHaveLength(6); // the other admin's version (here: nothing stored) replaced our edit
    expect(screen.queryByText(/^Saved/)).not.toBeInTheDocument();
  });

  it('removing a session with lines in it asks first, then clears them', async () => {
    localStorage.setItem('ucg-lineups:sa-tab:m1', 'setup');
    store.loadSaDoc.mockResolvedValue(storedFixture());
    const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true);
    const user = userEvent.setup();
    render(<SessionAssignmentsTab meetId="m1" />);
    await screen.findByRole('heading', { name: 'Sessions' });
    await user.click(screen.getByRole('button', { name: 'Remove session 3' }));
    expect(confirm).toHaveBeenLastCalledWith(expect.stringMatching(/Remove session 3\? 1 line placed in it will become unplaced/));
    expect(sessionRows()).toHaveLength(6);
    await user.click(screen.getByRole('button', { name: 'Remove session 3' }));
    expect(sessionRows()).toHaveLength(5);
    await waitFor(() => expect(store.saveSaFields).toHaveBeenCalled(), { timeout: 4000 });
    const fields = store.saveSaFields.mock.calls[0][2];
    expect(Object.keys(fields).sort()).toEqual(['plan', 'settings', 'synchroPicks'].sort());
    const placed = Object.values(JSON.parse(fields.plan).assignments as Record<string, { session: number | null }>).filter((a) => a.session === 3);
    expect(placed).toHaveLength(0);
    confirm.mockRestore();
  });

  it('removing an empty session needs no confirmation; the day can be changed and a typed time is tidied', async () => {
    localStorage.setItem('ucg-lineups:sa-tab:m1', 'setup');
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    const user = userEvent.setup();
    render(<SessionAssignmentsTab meetId="m1" />);
    await screen.findByRole('heading', { name: 'Sessions' });
    await choose(user, screen.getByRole('combobox', { name: 'Day of session 3' }), 'Friday');
    const start = screen.getByLabelText('Start of session 3');
    await user.clear(start);
    await user.type(start, '1.15p');
    await user.tab();
    expect(start).toHaveValue('1:15 PM');
    await user.click(screen.getByRole('button', { name: 'Remove session 6' }));
    expect(confirm).toHaveBeenCalledTimes(1); // GymACT's reserved row is in session 6
    confirm.mockRestore();
  });

  it('keeps a typed non-time in the box and marks it', async () => {
    localStorage.setItem('ucg-lineups:sa-tab:m1', 'setup');
    const user = userEvent.setup();
    render(<SessionAssignmentsTab meetId="m1" />);
    await screen.findByRole('heading', { name: 'Sessions' });
    const start = screen.getByLabelText('Start of session 2');
    await user.clear(start);
    await user.type(start, 'soon');
    await user.tab();
    expect(start).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByRole('alert')).toHaveTextContent('Type a time such as 7:30 AM.');
    expect(store.saveSaFields).not.toHaveBeenCalled();
  });

  it('adds a per-gym override under Gym times', async () => {
    localStorage.setItem('ucg-lineups:sa-tab:m1', 'setup');
    const user = userEvent.setup();
    render(<SessionAssignmentsTab meetId="m1" />);
    await screen.findByRole('heading', { name: 'Sessions' });
    await user.click(screen.getByText('Gym times for session 1'));
    const box = screen.getByLabelText('Start for Orange in session 1');
    await user.type(box, '8');
    await user.tab();
    expect(box).toHaveValue('8:00 AM');
    await user.click(screen.getByRole('button', { name: 'Add session' }));
    await waitFor(() => expect(store.saveSaFields).toHaveBeenCalled(), { timeout: 4000 });
    const settings = JSON.parse(store.saveSaFields.mock.calls[0][2].settings);
    expect(settings.sessions[0].gymTimes).toEqual({ orange: { start: '08:00' } });
  });
});
