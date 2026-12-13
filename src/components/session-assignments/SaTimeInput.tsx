// Written for ucg-lineups. A time box in the Exports style: type "730", "7.30a" or "19:30" and it tidies itself into "7:30 AM" when you
// leave the box. The value it reports (and takes) is 'HH:MM'; text that is not a time is kept in the box, marked, and not reported.
import { useId, useState } from 'react';
import { hmToText, textToHm } from '../../lib/session-assignments/time-text';

export function SaTimeInput({ label, value, onCommit, optional = false, placeholder = 'e.g. 7:30 AM' }: {
  /** Accessible name (visible text is in the table header). */
  label: string;
  value: string | undefined;
  /** `undefined` = the box was emptied (only for `optional` boxes). */
  onCommit: (hm: string | undefined) => void;
  optional?: boolean;
  placeholder?: string;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const [bad, setBad] = useState(false);
  const errId = useId();
  const finish = () => {
    if (draft === null) return;
    const hm = textToHm(draft);
    if (hm === null || (hm === '' && !optional)) { setBad(true); return; }
    setBad(false);
    setDraft(null);
    onCommit(hm === '' ? undefined : hm);
  };
  return (
    <>
      <input
        type="text" className="sa-time" aria-label={label} placeholder={placeholder}
        value={draft ?? hmToText(value)} aria-invalid={bad || undefined} aria-describedby={bad ? errId : undefined}
        onChange={(e) => { setDraft(e.target.value); setBad(false); }}
        onBlur={finish}
        onKeyDown={(e) => { if (e.key === 'Enter') finish(); }}
      />
      {bad && <div id={errId} className="sa-bad" role="alert">Type a time such as 7:30 AM.</div>}
    </>
  );
}
