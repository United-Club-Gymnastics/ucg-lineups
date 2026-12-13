// Written for ucg-lineups. The Publish card on Review & export, through the tab and its doc hook (Firestore store mocked):
// disabled while blocked, the confirm dialog, one write with the snapshot, the zip only after the write, a conflict downloads nothing,
// "Changed since publish: N lines" and the changed-only second export, "Download again".
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { loadFixture2026 } from '../../src/lib/session-assignments/__fixtures__/load';
import { assignAll } from '../../src/lib/session-assignments/assign';
import { defaultSettings } from '../../src/lib/session-assignments/defaults';
import { ALL_PART_KEYS, encodeParts } from '../../src/lib/session-assignments/doc-codec';
import { buildModel } from '../../src/lib/session-assignments/lines';
import { emptyDoc, setLineSession } from '../../src/lib/session-assignments/plan-state';
import { buildSnapshot, publishBlockers } from '../../src/lib/session-assignments/publish';
import { emptyPlan } from '../../src/lib/session-assignments/rules';
import type { SaInput } from '../../src/lib/session-assignments/types';

const fb = vi.hoisted(() => ({ db: {}, auth: { currentUser: { email: 'me@unitedclubgymnastics.org' } } }));
vi.mock('../../src/lib/firebase', () => fb);
const store = vi.hoisted(() => ({ loadSaDoc: vi.fn(), saveSaFields: vi.fn() }));
vi.mock('../../src/lib/data/sa-store', () => store);
const dl = vi.hoisted(() => ({ downloadIcontactZip: vi.fn() }));
vi.mock('../../src/components/session-assignments/icontact-download', () => dl);

import SessionAssignmentsTab from '../../src/components/session-assignments/SessionAssignmentsTab';
import type { IcontactExport } from '../../src/lib/session-assignments/icontact';

const fx = loadFixture2026();
// A few clubs with addresses, two of them sharing one, and a plan the engine places completely.
const keep = fx.input.clubs.slice(0, 4).map((c) => c.clubKey);
const input: SaInput = {
  ...fx.input,
  clubs: fx.input.clubs.filter((c) => keep.includes(c.clubKey)).map((c, i) => ({ ...c, email: i < 2 ? 'shared@x.org' : `club${i}@x.org` })),
  athletes: fx.input.athletes.filter((a) => keep.includes(a.clubKey)),
  surveys: fx.input.surveys.filter((s) => keep.includes(s.clubKey)),
  pairs: [],
};
const model = buildModel(input, defaultSettings());
const plan = assignAll(model, emptyPlan(model));
const blockersOf = (p = plan) => publishBlockers(model, p, {}).length;

function stored(extra: Record<string, unknown> = {}, p = plan) {
  const doc = { ...emptyDoc(), input, plan: p };
  return { ...encodeParts(doc, ALL_PART_KEYS), v: 1, status: 'draft', updatedAt: 'T1', updatedBy: 'x@unitedclubgymnastics.org', ...extra };
}

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  localStorage.setItem('ucg-lineups:sa-tab:m1', 'review');
  store.saveSaFields.mockResolvedValue({ ok: true, updatedAt: 'T2' });
});

const open = async () => { render(<SessionAssignmentsTab meetId="m1" meetName="UCG Nationals 2027" />); return screen.findByRole('heading', { name: 'Publish' }); };

describe('Publish card', () => {
  it('fixture sanity: the plan has no blockers', () => { expect(blockersOf()).toBe(0); });

  it('is disabled while the plan has blockers, and says how many', async () => {
    store.loadSaDoc.mockResolvedValue(stored({}, emptyPlan(model)));
    await open();
    expect(screen.getByRole('button', { name: 'Publish and download for iContact' })).toBeDisabled();
    expect(screen.getByText(/Fix the \d+ blockers? listed above first/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Download again' })).toBeDisabled();
    expect(screen.getByText('Draft')).toBeInTheDocument();
  });

  it('confirm dialog states the contact count and that nothing is sent; publishing writes once, then downloads', async () => {
    const user = userEvent.setup();
    store.loadSaDoc.mockResolvedValue(stored());
    await open();
    expect(screen.getByText('No blockers')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Publish and download for iContact' }));
    const contacts = new Set(buildSnapshot(model, plan, {}).recipients.flatMap((r) => r.emails.map((e) => e.toLowerCase()))).size;
    expect(await screen.findByText(new RegExp(`The zip holds ${contacts} contacts \\(contacts\\.csv\\)`))).toBeInTheDocument();
    expect(screen.getAllByText(/Nothing is sent from Lineups/).length).toBeGreaterThan(0);
    expect(dl.downloadIcontactZip).not.toHaveBeenCalled();
    expect(store.saveSaFields).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Publish and download' }));
    await waitFor(() => expect(dl.downloadIcontactZip).toHaveBeenCalledTimes(1));
    expect(store.saveSaFields).toHaveBeenCalledTimes(1);
    const [, , fields, expected, by] = store.saveSaFields.mock.calls[0];
    expect(fields).toMatchObject({ status: 'published', publishedBy: 'me@unitedclubgymnastics.org' });
    expect(JSON.parse(fields.publishedSnapshot)).toEqual(JSON.parse(JSON.stringify(buildSnapshot(model, plan, {}))));
    expect(fields.publishedChangedKeys).toBe('null');
    expect(Number.isNaN(Date.parse(fields.publishedAt))).toBe(false);
    expect(expected).toBe('T1');
    expect(by).toBe('me@unitedclubgymnastics.org');
    const exp = dl.downloadIcontactZip.mock.calls[0][0] as IcontactExport;
    expect(exp.zipName).toBe('UCG Nationals 2027 - session assignments for iContact.zip');
    expect(exp.update).toBe(false);
    expect(exp.sendCount).toBe(contacts);
    expect(await screen.findByText(/^Published\. Downloaded/)).toBeInTheDocument();
    expect(screen.getByText(/Published .* by me@unitedclubgymnastics\.org/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Download again' })).toBeEnabled();
  });

  it('a save that fails (for example a document that is too large) downloads nothing and shows why', async () => {
    const user = userEvent.setup();
    store.loadSaDoc.mockResolvedValue(stored());
    store.saveSaFields.mockRejectedValue(new Error('The session assignments plan is too large to save.'));
    await open();
    await user.click(screen.getByRole('button', { name: 'Publish and download for iContact' }));
    await user.click(await screen.findByRole('button', { name: 'Publish and download' }));
    expect(await screen.findByText(/plan is too large to save/)).toBeInTheDocument();
    expect(dl.downloadIcontactZip).not.toHaveBeenCalled();
  });

  it('a conflict (someone saved first) downloads nothing and says so', async () => {
    const user = userEvent.setup();
    store.loadSaDoc.mockResolvedValue(stored());
    store.saveSaFields.mockResolvedValue({ ok: false, conflict: true, updatedBy: 'nate@unitedclubgymnastics.org' });
    await open();
    await user.click(screen.getByRole('button', { name: 'Publish and download for iContact' }));
    await user.click(await screen.findByRole('button', { name: 'Publish and download' }));
    expect(await screen.findByText(/nate@unitedclubgymnastics\.org saved changes first, so nothing was published or downloaded/)).toBeInTheDocument();
    expect(dl.downloadIcontactZip).not.toHaveBeenCalled();
    expect(screen.queryByText(/^Published\. Downloaded/)).toBeNull();
  });

  it('a published plan edited afterwards shows the change count; the next Publish exports only the changed contact; the link is not a change', async () => {
    const user = userEvent.setup();
    const published = buildSnapshot(model, plan, {});
    const l = model.lines.find((x) => plan.assignments[x.id]?.session != null && x.clubKey === keep[3])!;
    const moved = setLineSession(plan, l.id, (plan.assignments[l.id].session as number) % model.sessionCount + 1);
    store.loadSaDoc.mockResolvedValue(stored({ status: 'published', publishedAt: '2026-12-10T12:00:00.000Z', publishedBy: 'julia@unitedclubgymnastics.org', publishedSnapshot: JSON.stringify(published), publishedChangedKeys: 'null' }, moved));
    await open();
    expect(screen.getByText('Changed since publish: 1 line')).toBeInTheDocument();
    expect(screen.getByText(/1 contact would be in the next export/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Publish and download for iContact' }));
    expect(await screen.findByText(/The zip holds 1 changed contact \(changed-contacts\.csv\)/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Publish and download' }));
    await waitFor(() => expect(dl.downloadIcontactZip).toHaveBeenCalledTimes(1));
    const exp = dl.downloadIcontactZip.mock.calls[0][0] as IcontactExport;
    expect(exp.update).toBe(true);
    expect(exp.sendCount).toBe(1);
    expect(exp.files.map((f) => f.name)).toContain('changed-contacts.csv');
    expect(store.saveSaFields.mock.calls[0][2].publishedChangedKeys).toBe(JSON.stringify([keep[3]]));
  });

  it('a published plan that has not changed reads Published, Publish says nothing changed, and Download again rebuilds the stored export', async () => {
    const user = userEvent.setup();
    const published = buildSnapshot(model, plan, {});
    store.loadSaDoc.mockResolvedValue(stored({ status: 'draft', publishedAt: '2026-12-10T12:00:00.000Z', publishedBy: 'julia@unitedclubgymnastics.org', publishedSnapshot: JSON.stringify(published), publishedChangedKeys: JSON.stringify([keep[3]]) }));
    await open();
    expect(screen.getByText(/^Published .* by julia@unitedclubgymnastics\.org/)).toBeInTheDocument();
    expect(screen.queryByText(/Changed since publish/)).toBeNull();
    expect(screen.getByRole('button', { name: 'Publish and download for iContact' })).toBeDisabled();
    expect(screen.getByText(/Nothing has changed since the last publish/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Download again' }));
    await waitFor(() => expect(dl.downloadIcontactZip).toHaveBeenCalledTimes(1));
    const exp = dl.downloadIcontactZip.mock.calls[0][0] as IcontactExport;
    expect(exp.update).toBe(true);
    expect(exp.sendCount).toBe(1);
    expect(store.saveSaFields).not.toHaveBeenCalled();
  });

  it('the link field accepts https only, and typing one is a plan edit that autosaves (not a change since publish)', async () => {
    const user = userEvent.setup();
    const published = buildSnapshot(model, plan, {});
    store.loadSaDoc.mockResolvedValue(stored({ status: 'published', publishedAt: '2026-12-10T12:00:00.000Z', publishedBy: 'j@x.org', publishedSnapshot: JSON.stringify(published), publishedChangedKeys: 'null' }));
    await open();
    const field = screen.getByLabelText(/Link for 'View Sessions Live'/);
    await user.type(field, 'http://nope.test');
    expect(screen.getByText(/Enter a link starting with https:\/\//)).toBeInTheDocument();
    await user.clear(field);
    await user.type(field, 'https://live.example.test/x');
    expect(screen.queryByText(/Enter a link starting with https:\/\//)).toBeNull();
    expect(screen.queryByText(/Changed since publish/)).toBeNull();
    expect(screen.getByText(/^Published .* by j@x\.org/)).toBeInTheDocument();
  });
});
