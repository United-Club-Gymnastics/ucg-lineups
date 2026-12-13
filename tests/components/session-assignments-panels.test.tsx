// Ported from ucg-platform@e62f98a5 tests/components/session-assignments-panels.test.tsx — keep in sync by hand
// Changed: styled `Select`s (driven with `choose`), `onError` / `eventName` props, the busy state of Data / Sessions & gyms through the new `busy` prop.
// Dropped: platform-only cases (the Data panel's platform card, the Sessions & gyms editing cases that session-assignments-tab.test.tsx covers).
// Added: the email preview, the Export card and its T4 slot.
//
// The Session assignments panels on the anonymised 2026 fixture: hand edits (yellow cells, chips + Reset, volunteer tick),
// filters, gym-load bands and the Review blockers. The tab's loading/saving is tested in session-assignments-tab.test.tsx; here the panels get a state holder.
import { useState } from 'react';
import { describe, it, expect } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { loadFixture2026 } from '../../src/lib/session-assignments/__fixtures__/load';
import { assignAll } from '../../src/lib/session-assignments/assign';
import { defaultSettings } from '../../src/lib/session-assignments/defaults';
import { buildModel } from '../../src/lib/session-assignments/lines';
import { DEFAULT_ASSIGN_FILTERS, emptyDoc, fillMissing, type SaAssignFilters, type SaDoc } from '../../src/lib/session-assignments/plan-state';
import { synchroRows } from '../../src/lib/session-assignments/review';
import { emptyPlan } from '../../src/lib/session-assignments/rules';
import { allStatuses } from '../../src/lib/session-assignments/status';
import type { SaPlan } from '../../src/lib/session-assignments/types';
import { SaAssignPanel } from '../../src/components/session-assignments/SaAssignPanel';
import { SaDataPanel } from '../../src/components/session-assignments/SaDataPanel';
import { SaLoadPanel } from '../../src/components/session-assignments/SaLoadPanel';
import { EMPTY_META } from '../../src/lib/session-assignments/doc-codec';
import { SaReviewPanel } from '../../src/components/session-assignments/SaReviewPanel';
import { SaSetupPanel } from '../../src/components/session-assignments/SaSetupPanel';
import { DEFAULT_SYNCHRO_FILTERS, type SaSynchroFilters as SynchroFilters } from '../../src/lib/session-assignments/synchro-filter';
import { SaSynchroPanel } from '../../src/components/session-assignments/SaSynchroPanel';
import { choose, optionLabels } from '../helpers/select';

const fx = loadFixture2026();
// The Review panel's save / publish wiring (T4); the Publish card has its own tests in session-assignments-publish.test.tsx.
const noPublish = { update: () => {}, meta: EMPTY_META, pending: false, publish: async () => ({ ok: true as const }) };
const settings = defaultSettings();
const model = buildModel(fx.input, settings);
const solved = assignAll(model, emptyPlan(model));

function useHarness(withPrior: boolean, startPlan: SaPlan) {
  const [doc, setDoc] = useState<SaDoc>({ ...emptyDoc(settings), input: fx.input, plan: startPlan, prior: withPrior ? fx.prior : null, priorName: withPrior ? 'ScoreFlippers 2026.xlsx' : null });
  const update = (fn: (d: SaDoc) => SaDoc) => setDoc((d) => fn(d));
  const plan = fillMissing(model, doc.plan);
  return { doc, update, plan, edit: (fn: (p: SaPlan) => SaPlan) => update((d) => ({ ...d, plan: fn(fillMissing(model, d.plan)) })) };
}

function AssignHarness({ withPrior = false, startPlan = solved, phase = 'idle' }: { withPrior?: boolean; startPlan?: SaPlan; phase?: 'idle' | 'assigning' | 'improving' }) {
  const h = useHarness(withPrior, startPlan);
  const [filters, setFiltersState] = useState<SaAssignFilters>(DEFAULT_ASSIGN_FILTERS);
  return (
    <SaAssignPanel filters={filters} setFilters={(patch) => setFiltersState((f) => ({ ...f, ...patch }))} onError={() => {}}
      doc={h.doc} model={model} modelError={null} update={h.update} plan={h.plan} statuses={allStatuses(model, h.plan)}
      synchro={synchroRows(model, h.plan, h.doc.synchroPicks)} edit={h.edit} phase={phase} onAssign={() => {}} onCancel={() => {}}
    />
  );
}

/** A request chip's accessible name starts "Session n for <club> <label>:" and then lists its states. */
const chipName = (n: number, l: { club: string; label: string }) => (name: string) => name.startsWith(`Session ${n} for ${l.club} ${l.label}: `);
const mainRows = () => within(screen.getByRole('region', { name: 'Session assignments table' })).getAllByRole('row');
const firstRow = () => mainRows()[1];

describe('Assignments panel', () => {
  it('renders the working table inside its own scroll box, first 100 lines, with the spec columns', () => {
    render(<AssignHarness withPrior />);
    const box = screen.getByRole('region', { name: 'Session assignments table' });
    expect(box).toHaveClass('sa-scroll');
    const heads = within(box).getAllByRole('columnheader').map((h) => h.textContent);
    // Two-line rows (prototype A, 2026-11-11): five columns, last year under the session picker, read-only facts in Details.
    expect(heads).toEqual(['Club / line · gym', 'Session · last year', 'Status', 'Request · volunteer', 'Details']);
    expect(within(box).getAllByRole('row')).toHaveLength(101); // header + 100
    const l = model.lines[0];
    expect(within(box).getByLabelText(`UCG volunteer on ${l.club} ${l.label}`)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Show 100 more/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Start from comparison' })).toBeEnabled();
  });

  it('has the draft download with a session filter, and nothing from the platform', () => {
    render(<AssignHarness />);
    expect(screen.getByRole('button', { name: 'Download assignments (.xlsx)' })).toBeEnabled();
    expect(screen.getByRole('combobox', { name: 'Sessions to download' })).toHaveTextContent('All sessions');
    expect(screen.queryByText(/host/i)).toBeNull();
  });

  it('Details shows a Details row with the survey answers, and Open all details opens every line', () => {
    render(<AssignHarness />);
    const box = screen.getByRole('region', { name: 'Session assignments table' });
    const l = model.lines[0];
    const btn = within(box).getByRole('button', { name: `Details for ${l.club} ${l.label}` });
    expect(btn).toHaveTextContent(/^Details/);
    expect(btn).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(btn);
    expect(within(box).getByRole('button', { name: `Hide details for ${l.club} ${l.label}` })).toHaveAttribute('aria-expanded', 'true');
    expect(within(box).getAllByRole('row')).toHaveLength(102);
    expect(within(box).getByText('Survey answers')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Open all details' }));
    expect(within(box).getAllByRole('row')).toHaveLength(201);
    fireEvent.click(screen.getByRole('button', { name: 'Close all details' }));
    expect(within(box).getAllByRole('row')).toHaveLength(101);
  });

  it('hides the previous-year column and its buttons when no comparison file is loaded', async () => {
    const user = userEvent.setup();
    render(<AssignHarness />);
    expect(screen.queryByRole('columnheader', { name: /last year/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Start from comparison' })).toBeNull();
    expect(await optionLabels(user, screen.getByRole('combobox', { name: 'Filter by status' }))).not.toContain(expect.stringMatching(/Different from comparison/));
  });

  it('picking a session turns that cell yellow; releasing it clears the yellow', async () => {
    const user = userEvent.setup();
    render(<AssignHarness startPlan={emptyPlan(model)} />);
    const l = model.lines[0];
    const name = `Session for ${l.club} ${l.label}`;
    expect(screen.getByRole('combobox', { name }).closest('td')).not.toHaveClass('sa-hand');
    await choose(user, screen.getByRole('combobox', { name }), '4');
    expect(screen.getByRole('combobox', { name }).closest('td')).toHaveClass('sa-hand');
    await choose(user, screen.getByRole('combobox', { name }), '-');
    expect(screen.getByRole('combobox', { name }).closest('td')).not.toHaveClass('sa-hand');
  });

  it('a "can make" chip edit is marked with a Reset that restores the default', () => {
    render(<AssignHarness />);
    const row = firstRow();
    const l = model.lines[0];
    const last = within(row).getByRole('button', { name: chipName(6, l) });
    const before = last.getAttribute('aria-pressed');
    fireEvent.click(last);
    expect(within(firstRow()).getByRole('button', { name: chipName(6, l) }).getAttribute('aria-pressed')).not.toBe(before);
    expect(firstRow().querySelector('.sa-chips')).toHaveClass('edited');
    fireEvent.click(within(firstRow()).getByRole('button', { name: 'Reset' }));
    expect(firstRow().querySelector('.sa-chips')).not.toHaveClass('edited');
    expect(within(firstRow()).getByRole('button', { name: chipName(6, l) }).getAttribute('aria-pressed')).toBe(before);
  });

  it('request chips: a legend, a state in each name, an assigned ring and a can-make fill', () => {
    render(<AssignHarness />);
    const legend = screen.getByLabelText('Request chips key');
    ['Can make', 'Can’t make', 'Preferred day', 'Preferred day and time', 'Assigned'].forEach((t) => expect(within(legend).getByText(t)).toBeInTheDocument());
    const l = model.lines[0];
    const n = solved.assignments[l.id].session!;
    const chip = within(firstRow()).getByRole('button', { name: chipName(n, l) });
    expect(chip).toHaveClass('assigned');
    expect(chip.getAttribute('aria-label')).toMatch(/assigned/);
    expect(chip.textContent).toBe(String(n));
    const cant = within(firstRow()).getAllByRole('button', { name: (x) => /can’t make/.test(x) });
    cant.forEach((b) => { expect(b).not.toHaveClass('can'); expect(b).toHaveAttribute('aria-pressed', 'false'); });
  });

  it('every status pill carries a word', () => {
    render(<AssignHarness />);
    const pills = within(screen.getByRole('region', { name: 'Session assignments table' })).getAllByText(/^(Met|Day|Missed|Not placed|Breaks)/, { selector: '.badge' });
    expect(pills.length).toBeGreaterThan(0);
    pills.forEach((p) => expect((p.textContent ?? '').trim().length).toBeGreaterThan(2));
  });

  it('the volunteer tick toggles, and the status filter narrows the rows', async () => {
    const user = userEvent.setup();
    render(<AssignHarness />);
    const l = model.lines[0];
    const box = screen.getByLabelText(`UCG volunteer on ${l.club} ${l.label}`) as HTMLInputElement;
    const was = box.checked;
    fireEvent.click(box);
    expect((screen.getByLabelText(`UCG volunteer on ${l.club} ${l.label}`) as HTMLInputElement).checked).toBe(!was);
    await choose(user, screen.getByRole('combobox', { name: 'Filter by status' }), 'missed');
    const missedRows = mainRows().length - 1;
    expect(missedRows).toBeLessThan(100);
    const st = allStatuses(model, solved);
    expect(missedRows).toBe([...st.values()].filter((s) => s.kind === 'missed').length || 1); // "No lines match." row when none
    await choose(user, screen.getByRole('combobox', { name: 'Filter by gym' }), 'purple');
    expect(screen.queryByText('Synchro pairs')).toBeNull(); // its own sub-tab now
  });

  it('search matches the club, level or notes', () => {
    render(<AssignHarness />);
    const club = model.lines[5].club;
    fireEvent.change(screen.getByLabelText('Search club, level or notes'), { target: { value: club } });
    const rows = mainRows().slice(1);
    expect(rows.length).toBeGreaterThan(0);
    rows.forEach((r) => expect(r.textContent).toContain(club));
  });
});

describe('while a run is in progress', () => {
  it.each(['assigning', 'improving'] as const)('(%s) blocks hand edits: session selects, chips, volunteer ticks, Reset and synchro picks', (phase) => {
    const withEdit = { ...solved, assignments: { ...solved.assignments, [model.lines[0].id]: { ...solved.assignments[model.lines[0].id], available: [2, 3] } } };
    render(<AssignHarness startPlan={withEdit} phase={phase} />);
    const l = model.lines[0];
    expect(screen.getByRole('combobox', { name: `Session for ${l.club} ${l.label}` })).toBeDisabled();
    expect(screen.getByLabelText(`UCG volunteer on ${l.club} ${l.label}`)).toBeDisabled();
    expect(screen.getByRole('button', { name: chipName(2, l) })).toBeDisabled();
    expect(within(firstRow()).getByRole('button', { name: 'Reset' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Clear automatic picks' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Download assignments (.xlsx)' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: chipName(2, l) }));
    expect(firstRow().querySelector('.sa-chips')).toHaveClass('edited'); // unchanged (still the seeded edit)
    expect(within(firstRow()).getByRole('button', { name: chipName(2, l) })).toHaveAttribute('aria-pressed', 'true');
  });
  it('the Synchro pairs panel lists the pairs, filters them, lets you pick a session, and locks the picks while busy', async () => {
    const user = userEvent.setup();
    const doc = { ...emptyDoc(settings), input: fx.input, plan: solved };
    const synchro = synchroRows(model, solved, {});
    function Wrap({ busy }: { busy: boolean }) {
      const [filters, setF] = useState<SynchroFilters>(DEFAULT_SYNCHRO_FILTERS);
      return <SaSynchroPanel doc={doc} model={model} modelError={null} update={() => {}} synchro={synchro} busy={busy} filters={filters} setFilters={(p) => setF((f) => ({ ...f, ...p }))} />;
    }
    const { unmount } = render(<Wrap busy={false} />);
    expect(screen.getByRole('heading', { name: 'Synchro pairs' })).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent(`Showing ${synchro.length} of ${synchro.length} pairs`);
    const picks = screen.getAllByRole('combobox', { name: /^Synchro session for / });
    expect(picks).toHaveLength(synchro.length);
    picks.forEach((x) => expect(x).toBeEnabled());
    expect(synchro.length).toBeGreaterThan(1);
    const clubSel = screen.getByRole('combobox', { name: 'Filter by club' });
    const labels = await optionLabels(user, clubSel);
    expect(labels[0]).toBe('All clubs');
    await choose(user, clubSel, labels[1]);
    const n = Number(/Showing (\d+) of/.exec(screen.getByRole('status').textContent ?? '')![1]);
    expect(n).toBeGreaterThan(0);
    expect(n).toBeLessThanOrEqual(synchro.length);
    expect(screen.getAllByRole('combobox', { name: /^Synchro session for / })).toHaveLength(n);
    fireEvent.change(screen.getByLabelText('Search synchro pairs'), { target: { value: 'zzz no such pair' } });
    expect(screen.getByText('No pairs match.')).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent(`Showing 0 of ${synchro.length} pairs`);
    unmount();
    render(<Wrap busy />);
    screen.getAllByRole('combobox', { name: /^Synchro session for / }).forEach((x) => expect(x).toBeDisabled());
  });
  it('Sessions & gyms and Data are read-only with a note while busy', () => {
    const doc = { ...emptyDoc(settings), input: fx.input };
    render(<SaSetupPanel doc={doc} model={model} modelError={null} update={() => {}} busy />);
    expect(screen.getByLabelText('Cap for Orange')).toBeDisabled();
    expect(screen.getByRole('combobox', { name: 'Yellow gym levels in session 1' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Add reserved capacity' })).toBeDisabled();
    expect(screen.getByText(/Wait for it to finish or stop it on Assignments/)).toBeInTheDocument();
  });
  it('the Data tab has the sixth upload and is locked while busy', () => {
    render(<SaDataPanel doc={emptyDoc(settings)} model={null} modelError={null} update={() => {}} report={null} setReport={() => {}} busy />);
    expect(screen.getByLabelText('Independent contact emails')).toBeDisabled();
    expect(screen.getByLabelText('Full athlete details export')).toBeDisabled();
  });
});

describe('Reserved capacity on a short event', () => {
  it('Review lists a reserved row on a session the event does not have as a blocker', () => {
    const short = { ...settings, sessions: settings.sessions.slice(0, 3) };
    const m3 = buildModel(fx.input, short);
    const doc = { ...emptyDoc(short), input: fx.input };
    const plan = emptyPlan(m3);
    render(<SaReviewPanel doc={{ ...doc, plan }} model={m3} modelError={null} plan={plan} statuses={allStatuses(m3, plan)} synchro={synchroRows(m3, plan, {})} eventName="Nationals" onError={() => {}} {...noPublish} />);
    expect(screen.getByText(/1 reserved capacity row on a session or gym this event doesn't have/)).toBeInTheDocument();
    expect(screen.getByText(/GymACT: Session 6 is not on this event/)).toBeInTheDocument();
  });
});

describe('Gym load and Review', () => {
  it('shows each gym by session with reserved capacity counted, and a band class per cell', () => {
    const { container } = render(<SaLoadPanel model={model} plan={solved} modelError={null} />);
    const orange = screen.getByRole('region', { name: 'Orange gym load' });
    const rows = within(orange).getAllByRole('row');
    expect(rows).toHaveLength(7);
    const s6 = within(rows[6]).getAllByRole('cell');
    expect(s6.slice(1, 7).every((c) => /^(\d+)/.test(c.textContent ?? '') && Number.parseInt(c.textContent ?? '0', 10) >= 10)).toBe(true);
    expect(container.querySelectorAll('.sa-load.over')).toHaveLength(0);
    expect(container.querySelectorAll('.sa-load.ok, .sa-load.warn').length).toBeGreaterThan(0);
  });

  it('Review lists blockers for an unplaced plan and the comparison card when a file is loaded', () => {
    const plan = emptyPlan(model);
    const doc = { ...emptyDoc(settings), input: fx.input, plan, prior: fx.prior, priorName: 'ScoreFlippers 2026.xlsx' };
    render(<SaReviewPanel doc={doc} model={model} modelError={null} plan={plan} statuses={allStatuses(model, plan)} synchro={synchroRows(model, plan, {})} eventName="Nationals" onError={() => {}} {...noPublish} />);
    expect(screen.getByText(/These must be fixed first/)).toBeInTheDocument();
    expect(screen.getByText('Compared with ScoreFlippers 2026.xlsx')).toBeInTheDocument();
    expect(screen.getByText('UCG volunteers per session')).toBeInTheDocument();
  });

  it('Review for an engine plan lists only what the engine could not place, and the missed-day contacts', () => {
    const doc = { ...emptyDoc(settings), input: fx.input, plan: solved };
    render(<SaReviewPanel doc={doc} model={model} modelError={null} plan={solved} statuses={allStatuses(model, solved)} synchro={synchroRows(model, solved, {})} eventName="Nationals" onError={() => {}} {...noPublish} />);
    const notPlaced = [...allStatuses(model, solved).values()].filter((x) => x.kind === 'none' || x.kind === 'bad').length;
    expect(screen.getByText(`These must be fixed first (${notPlaced}):`)).toBeInTheDocument();
    expect(screen.getByText(/Missed their preferred day/)).toBeInTheDocument();
    expect(screen.queryByText(/Changed by the host/)).toBeNull();
  });

  it('Review has the Export card with the draft download and the Publish card under it', () => {
    const doc = { ...emptyDoc(settings), input: fx.input, plan: solved };
    const { container } = render(<SaReviewPanel doc={doc} model={model} modelError={null} plan={solved} statuses={allStatuses(model, solved)} synchro={synchroRows(model, solved, {})} eventName="Nationals" onError={() => {}} {...noPublish} />);
    expect(screen.getByRole('heading', { name: 'Export' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Download assignments (.xlsx)' })).toBeEnabled();
    expect(container.querySelector('[data-sa-slot="publish"]')).toBeNull();
    expect(screen.getByRole('heading', { name: 'Publish' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Publish and download for iContact' })).toBeInTheDocument();
  });

  it('the email preview shows a contact\'s email (subject, address, table) and switches contact', async () => {
    const user = userEvent.setup();
    const doc = { ...emptyDoc(settings), input: fx.input, plan: solved };
    render(<SaReviewPanel doc={doc} model={model} modelError={null} plan={solved} statuses={allStatuses(model, solved)} synchro={synchroRows(model, solved, {})} eventName="2027 Nationals" onError={() => {}} {...noPublish} />);
    const pick = screen.getByRole('combobox', { name: 'Contact to preview' });
    const first = pick.textContent ?? '';
    expect(screen.getByText('Your 2027 Nationals session assignments')).toBeInTheDocument();
    const frame = screen.getByTitle(/^Email preview for /) as HTMLIFrameElement;
    expect(frame.getAttribute('sandbox')).toBe('');
    expect(frame.getAttribute('srcdoc')).toContain('Hello ');
    const labels = await optionLabels(user, pick);
    expect(labels.length).toBeGreaterThan(5);
    await choose(user, pick, labels[3]);
    expect(screen.getByRole('combobox', { name: 'Contact to preview' }).textContent).not.toBe(first);
  });
});
