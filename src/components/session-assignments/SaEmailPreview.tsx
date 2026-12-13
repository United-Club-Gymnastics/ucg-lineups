// Written for lineups (no platform source; the platform shows this email only after Publish). Review & export: pick a contact (a club or an
// independent) and see the assignment email they would get, drawn from the plan as it is now with `buildSnapshot` + `renderAssignmentEmail`
// (the copied publish.ts). Nothing is sent from here. The HTML sits in a sandboxed iframe so the email's own styles stay inside it.
import { useMemo, useState } from 'react';
import Select from '../Select';
import { Badge } from '../ui';
import { buildSnapshot, renderAssignmentEmail, validSessionsUrl } from '../../lib/session-assignments/publish';
import type { SaModel, SaPlan } from '../../lib/session-assignments/types';

export function SaEmailPreview({ model, plan, synchroPicks, eventName, sessionsUrl }: {
  model: SaModel; plan: SaPlan; synchroPicks: Record<string, number>; eventName: string; sessionsUrl: string | null | undefined;
}) {
  const recipients = useMemo(() => buildSnapshot(model, plan, synchroPicks).recipients, [model, plan, synchroPicks]);
  const [picked, setPicked] = useState<string | null>(null);
  const current = recipients.find((r) => r.key === picked) ?? recipients[0] ?? null;
  const email = useMemo(() => (current ? renderAssignmentEmail(current, { eventName, sessionsUrl: validSessionsUrl(sessionsUrl), updated: false }) : null), [current, eventName, sessionsUrl]);

  return (
    <section className="sa-card" aria-labelledby="sa-prev-title">
      <h3 className="sa-title" id="sa-prev-title">Email preview</h3>
      <p className="sa-muted">The email each contact would get for the plan as it is now. Nothing is sent from here. Placed lines only: a line with no session is not in it.</p>
      {!current || !email ? <p className="sa-muted">No placed lines yet, so there is no email to show.</p> : (
        <>
          <div className="sa-row">
            <Select aria-label="Contact to preview" value={current.key} onChange={setPicked}
              options={recipients.map((r) => ({ value: r.key, label: `${r.name}${r.independent ? ' (independent)' : ''}${r.emails.length ? '' : ' - no email'}` }))} />
            <span className="sa-muted" role="status">{recipients.length} contacts have placed lines</span>
          </div>
          <dl className="sa-mail-head">
            <dt>To</dt>
            <dd>{current.emails.length ? <span className="sa-email">{current.emails.join(', ')}</span> : <Badge tone="warn">No email on file</Badge>}</dd>
            <dt>Subject</dt>
            <dd>{email.subject}</dd>
          </dl>
          <iframe className="sa-mail-frame" title={`Email preview for ${current.name}`} sandbox="" srcDoc={email.html} />
          <details>
            <summary>Plain-text version</summary>
            <pre className="sa-mail-text">{email.text}</pre>
          </details>
        </>
      )}
    </section>
  );
}
