// Ported from ucg-platform@e62f98a5 src/components/session-assignments/SaSplitDialog.tsx — keep in sync by hand
// Changed: the "Move to" native select is lineups' styled `Select`.
// "Split…" dialog of the Assignments table (Julia 2026-11-12; prototype docs/plans/2026-11-12-sa-split-prototype.html): tick the athletes of a
// club's T&T line to move into a NEW part. A synchro partner left behind in the same part is asked about ("Bring <partner> too?").
import { useMemo, useState } from 'react';
import { Field, Modal } from '../ui';
import Select from '../Select';
import type { SaLine, SaModel } from '../../lib/session-assignments/types';
import { splitBaseLabel } from '../../lib/session-assignments/lines';

/** `target`: the number of an existing part, or 'new'. On an unsplit line the only destination is a new part (no select). */
export function SaSplitDialog({ model, line, onClose, onMove }: { model: SaModel; line: SaLine; onClose: () => void; onMove: (personKeys: string[], target: number | 'new') => void }) {
  const [ticked, setTicked] = useState<Set<string>>(() => new Set());
  const others = line.split ? Array.from({ length: line.split.parts }, (_, i) => i + 1).filter((k) => k !== line.split?.part) : [];
  const [target, setTarget] = useState<number | 'new'>(others[0] ?? 'new');
  const [ask, setAsk] = useState<{ athlete: string; partner: string; partnerKey: string } | null>(null);
  const names = model.settings.levelNames ?? {};
  const partnerOf = useMemo(() => {
    const m = new Map<string, string>();
    model.pairs.forEach((p) => { m.set(p.a, p.b); m.set(p.b, p.a); });
    return m;
  }, [model]);
  const inLine = useMemo(() => new Map(line.athletes.map((a) => [a.personKey, a])), [line]);
  const total = line.personKeys.length;
  const n = ticked.size;
  const title = `${line.split ? 'Move athletes in' : 'Split'} ${line.club} · ${splitBaseLabel(line.label)}${line.split ? ` (part ${line.split.part})` : ''}`;
  // moving to an existing part may take everyone; a new part must leave someone behind
  const blocked = n === 0 || (target === 'new' && n === total);

  const toggle = (key: string, on: boolean) => {
    setTicked((cur) => { const next = new Set(cur); if (on) next.add(key); else next.delete(key); return next; });
    const partner = partnerOf.get(key);
    if (on && partner && inLine.has(partner) && !ticked.has(partner)) setAsk({ athlete: inLine.get(key)?.name ?? key, partner: inLine.get(partner)?.name ?? partner, partnerKey: partner });
  };

  return (
    <>
    <Modal title={title} onClose={onClose}>
      <p className="sa-muted">Tick the athletes to move. A new part gets its own session when you click Assign the rest (or pick one by hand). Parts of one club are never put in the same session.</p>
      {line.split && (
        <Field label="Move to">
          <Select value={String(target)} onChange={(v) => setTarget(v === 'new' ? 'new' : Number(v))}
            options={[...others.map((k) => ({ value: String(k), label: `Part ${k}` })), { value: 'new', label: 'A new part' }]} />
        </Field>
      )}
      <ul className="sa-split-list">
        {line.athletes.map((a) => {
          const partner = partnerOf.get(a.personKey);
          const partnerName = partner ? inLine.get(partner)?.name : undefined;
          return (
            <li key={a.personKey}>
              <label>
                <input type="checkbox" checked={ticked.has(a.personKey)} onChange={(e) => toggle(a.personKey, e.target.checked)} />
                <span>
                  <b>{a.name}</b>
                  <span className="sa-muted sa-split-sub">{names[a.levelId] ?? a.levelId} · {a.apparatus.join(', ')}{partnerName ? ` · synchro with ${partnerName}` : ''}</span>
                </span>
              </label>
            </li>
          );
        })}
      </ul>
      {target === 'new' && n === total && <p className="sa-muted">Leave at least one athlete in this part.</p>}
      <div className="sa-row" style={{ justifyContent: 'flex-end', marginTop: 12 }}>
        <button type="button" className="btn ghost" onClick={onClose}>Cancel</button>
        <button type="button" className="btn primary" disabled={blocked} onClick={() => onMove([...ticked], target)}>Move {n} to {target === 'new' ? 'a new part' : `part ${target}`}</button>
      </div>
    </Modal>
    {ask && (
      <Modal title={`Bring ${ask.partner} too?`} onClose={() => setAsk(null)}>
        <p className="sa-muted">{ask.athlete} does synchro with {ask.partner}. If they end up in different sessions, their synchro moves to a separate session where both are free.</p>
        <div className="sa-row" style={{ justifyContent: 'flex-end', marginTop: 12 }}>
          <button type="button" className="btn ghost" onClick={() => setAsk(null)}>Leave them</button>
          <button type="button" className="btn primary" onClick={() => { setTicked((cur) => new Set(cur).add(ask.partnerKey)); setAsk(null); }}>Bring them too</button>
        </div>
      </Modal>
    )}
    </>
  );
}
