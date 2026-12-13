// Ported from ucg-platform@e62f98a5 tests/components/session-assignments-split.test.tsx — keep in sync by hand
// Changed: styled `Select`s (driven with `choose`), `onError` prop.
//
// Split a club's T&T line by athlete (Julia 2026-11-12): the Split… dialog, the synchro "Bring <partner> too?" prompt, the part rows and Merge back.
import { useMemo, useState } from 'react';
import { describe, it, expect } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { buildModel } from '../../src/lib/session-assignments/lines';
import { DEFAULT_ASSIGN_FILTERS, emptyDoc, fillMissing, type SaAssignFilters, type SaDoc } from '../../src/lib/session-assignments/plan-state';
import { synchroRows } from '../../src/lib/session-assignments/review';
import { allStatuses } from '../../src/lib/session-assignments/status';
import { ans, scene, settings, type SceneAthlete } from '../../src/lib/session-assignments/test-helpers';
import type { SaPlan } from '../../src/lib/session-assignments/types';
import { SaAssignPanel } from '../../src/components/session-assignments/SaAssignPanel';
import { choose, optionLabels } from '../helpers/select';

const t = (person: string, level: string, apparatus = ['TR', 'DM']): SceneAthlete => ({ person, club: 'Alumni', disc: 'TNT', level, apparatus });
const input = scene([{ key: 'Alumni' }], [t('Avery', 'NF'), t('Bram', 'IF'), t('Mara', 'HF', ['TR', 'SY']), t('Noor', 'HF', ['TR', 'SY'])], [['Alumni', 'TNT', ans()]], [['Mara|Alumni', 'Noor|Alumni']]);

function Harness() {
  const [doc, setDoc] = useState<SaDoc>({ ...emptyDoc(settings()), input });
  const [filters, setFilters] = useState<SaAssignFilters>(DEFAULT_ASSIGN_FILTERS);
  const model = useMemo(() => buildModel(input, doc.settings), [doc.settings]);
  const plan = fillMissing(model, doc.plan);
  const update = (fn: (d: SaDoc) => SaDoc) => setDoc((d) => fn(d));
  return (
    <SaAssignPanel filters={filters} setFilters={(p) => setFilters((f) => ({ ...f, ...p }))} doc={doc} model={model} modelError={null} update={update} onError={() => {}}
      plan={plan} statuses={allStatuses(model, plan)} synchro={synchroRows(model, plan, doc.synchroPicks)}
      edit={(fn: (p: SaPlan) => SaPlan) => update((d) => ({ ...d, plan: fn(fillMissing(model, d.plan)) }))} phase="idle" onAssign={() => {}} onCancel={() => {}} />
  );
}

const dialog = () => screen.getByRole('dialog', { name: /^(Split|Move athletes)/ });
const tick = (name: string) => fireEvent.click(within(dialog()).getByRole('checkbox', { name: new RegExp(`^${name}`) }));

describe('Split dialog', () => {
  it('an unsplit line has Split… and no part chip; the move button is disabled at 0 and when everyone would move', () => {
    render(<Harness />);
    expect(screen.queryByText(/part \d of \d/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /^Split Alumni/ }));
    const go = () => within(dialog()).getByRole('button', { name: /^Move \d to a new part/ });
    expect(go()).toBeDisabled();
    tick('Avery');
    expect(go()).toHaveTextContent('Move 1 to a new part');
    expect(go()).toBeEnabled();
    tick('Bram');
    expect(go()).toBeEnabled();
  });

  it('ticking a synchro partner asks "Bring <partner> too?": Bring them too ticks both, Leave them keeps one', () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: /^Split Alumni/ }));
    tick('Mara');
    const ask = screen.getByRole('dialog', { name: 'Bring Noor too?' });
    fireEvent.click(within(ask).getByRole('button', { name: 'Bring them too' }));
    expect(within(dialog()).getByRole('checkbox', { name: /^Noor/ })).toBeChecked();
    expect(within(dialog()).getByRole('button', { name: 'Move 2 to a new part' })).toBeEnabled();
    tick('Mara'); tick('Noor'); // untick both
    tick('Noor');
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Bring Mara too?' })).getByRole('button', { name: 'Leave them' }));
    expect(within(dialog()).getByRole('checkbox', { name: /^Mara/ })).not.toBeChecked();
  });

  it('moving athletes makes two parts with names, levels, an unplaced new part, and Merge back undoes it', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: /^Split Alumni/ }));
    tick('Avery'); tick('Bram');
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Move 2 to a new part' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getAllByText('part 1 of 2')).toHaveLength(1);
    expect(screen.getByText('part 2 of 2')).toBeInTheDocument();
    const list = screen.getByRole('list', { name: /part 2 of 2/ });
    expect(within(list).getByText(/Avery/)).toBeInTheDocument();
    expect(within(list).getByText(/Intermediate|IF/)).toBeInTheDocument();
    expect(screen.getAllByText('Split: 2 parts')).toHaveLength(2);
    const part2 = () => screen.getByRole('combobox', { name: /Session for Alumni .*part 2 of 2/ });
    expect(part2()).toHaveTextContent('-');
    await choose(user, screen.getByRole('combobox', { name: /Session for Alumni .*part 1 of 2/ }), '3');
    // part 2 can no longer pick session 3
    await user.click(part2());
    const taken = within(await screen.findByRole('listbox')).getAllByRole('option').find((o) => /other part/.test(o.textContent ?? ''));
    expect(taken).toHaveAttribute('aria-disabled', 'true');
    expect(taken?.getAttribute('data-value')).toBe('3');
    await user.keyboard('{Escape}');
    fireEvent.click(screen.getByRole('button', { name: /^Merge back/ }));
    expect(screen.queryByText(/part \d of \d/)).toBeNull();
  });
});

describe('Move athletes between parts', () => {
  const splitIt = (...names: string[]) => {
    fireEvent.click(screen.getByRole('button', { name: /^Split Alumni/ }));
    names.forEach(tick);
    fireEvent.click(within(dialog()).getByRole('button', { name: /^Move \d to a new part/ }));
  };
  it('a part of a split line says "Move athletes…", lists the other parts, and moves to an existing part', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    splitIt('Avery');
    expect(screen.queryByRole('button', { name: /^Split Alumni/ })).toBeNull();
    fireEvent.click(screen.getAllByRole('button', { name: /^Move athletes in Alumni/ })[0]); // part 1
    expect(await optionLabels(user, within(dialog()).getByRole('combobox', { name: 'Move to' }))).toEqual(['Part 2', 'A new part']);
    tick('Bram');
    expect(within(dialog()).getByRole('button', { name: 'Move 1 to part 2' })).toBeEnabled();
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Move 1 to part 2' }));
    const part2 = screen.getByRole('list', { name: /part 2 of 2/ });
    expect(within(part2).getByText(/Avery/)).toBeInTheDocument();
    expect(within(part2).getByText(/Bram/)).toBeInTheDocument();
  });
  it('to a new part must leave someone behind; to an existing part may take everyone (the emptied part disappears)', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    splitIt('Avery');
    fireEvent.click(screen.getAllByRole('button', { name: /^Move athletes in Alumni/ })[1]); // part 2 (only Avery)
    tick('Avery');
    expect(within(dialog()).getByRole('button', { name: 'Move 1 to part 1' })).toBeEnabled();
    await choose(user, within(dialog()).getByRole('combobox', { name: 'Move to' }), 'new');
    expect(within(dialog()).getByRole('button', { name: 'Move 1 to a new part' })).toBeDisabled();
    await choose(user, within(dialog()).getByRole('combobox', { name: 'Move to' }), '1');
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Move 1 to part 1' }));
    expect(screen.queryByText(/part \d of \d/)).toBeNull();
    expect(screen.getByRole('button', { name: /^Split Alumni/ })).toBeInTheDocument();
  });
  it('the synchro prompt works when moving from a part', () => {
    render(<Harness />);
    splitIt('Avery');
    fireEvent.click(screen.getAllByRole('button', { name: /^Move athletes in Alumni/ })[0]);
    tick('Mara');
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Bring Noor too?' })).getByRole('button', { name: 'Bring them too' }));
    expect(within(dialog()).getByRole('button', { name: 'Move 2 to part 2' })).toBeEnabled();
  });
});
