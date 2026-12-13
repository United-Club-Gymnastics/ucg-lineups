// Written for ucg-lineups (the platform's SaPublishCard emails clubs; here Publish = the iContact export and nothing is sent). Review & export:
// blockers and status, the optional "View Sessions Live" link, "Publish and download for iContact" (a confirm dialog, one Firestore write
// through the doc hook, then the zip) and "Download again" for the last published export.
import { useMemo, useState } from 'react';
import { Badge, Field, Modal } from '../ui';
import { buildSnapshot, validSessionsUrl } from '../../lib/session-assignments/publish';
import { changeSummary, icontactExport, parseSnapshot, publishView, type IcontactExport } from '../../lib/session-assignments/icontact';
import type { SaStoredMeta } from '../../lib/session-assignments/doc-codec';
import type { SaModel, SaPlan } from '../../lib/session-assignments/types';
import type { SaPublishSnapshot } from '../../lib/session-assignments/publish';
import { downloadIcontactZip } from './icontact-download';

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const when = (iso: string | null): string => { const d = iso ? new Date(iso) : null; return d && !Number.isNaN(d.getTime()) ? d.toLocaleString() : 'earlier'; };
/** The admin's local date (not UTC: late on a Thursday evening UTC is already Friday), YYYY-MM-DD. */
const localDay = (d: Date): string => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const day = (iso: string | null): string | undefined => { const d = iso ? new Date(iso) : null; return d && !Number.isNaN(d.getTime()) ? localDay(d) : undefined; };

export function SaPublishCard({ model, plan, synchroPicks, eventName, sessionsUrl, onSessionsUrl, meta, blockerCount, pending, publish, onError }: {
  model: SaModel; plan: SaPlan; synchroPicks: Record<string, number>; eventName: string;
  /** The plan's optional "View Sessions Live" link (blank = no button) and its editor (saves with the normal autosave). */
  sessionsUrl: string;
  onSessionsUrl: (v: string) => void;
  meta: SaStoredMeta;
  /** Review blockers (unplaced lines, broken rules, synchro, group types, reserved capacity). */
  blockerCount: number;
  /** An edit is waiting to save, or a save is running or failed. */
  pending: boolean;
  publish: (snapshot: SaPublishSnapshot, changedKeys: string[] | null) => Promise<{ ok: true } | { ok: false; message: string }>;
  onError: (m: string) => void;
}) {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const next = useMemo(() => buildSnapshot(model, plan, synchroPicks), [model, plan, synchroPicks]);
  const previous = useMemo(() => parseSnapshot(meta.publishedSnapshot), [meta.publishedSnapshot]);
  const change = useMemo(() => changeSummary(previous, next), [previous, next]);
  const link = validSessionsUrl(sessionsUrl);
  const urlBad = sessionsUrl.trim() !== '' && !link;

  const everPublished = previous !== null && !!meta.publishedAt;
  const view = publishView(everPublished, change);
  const exp = useMemo(() => icontactExport({ eventName, snapshot: next, previous: everPublished ? previous : null, sessionsUrl: link, on: localDay(new Date()) }), [eventName, next, previous, everPublished, link]);
  // The last published export, from what was stored: the same contacts, with the link as it is now.
  const again = useMemo<IcontactExport | null>(() => (previous && everPublished
    ? icontactExport({ eventName, snapshot: previous, changedKeys: meta.publishedChangedKeys, sessionsUrl: link, on: day(meta.publishedAt) }) : null), [eventName, previous, everPublished, meta.publishedChangedKeys, meta.publishedAt, link]);

  const nothingToSend = everPublished && exp.sendCount === 0;
  const reason = busy ? 'Working…'
    : pending ? 'Waiting for your last change to save.'
    : blockerCount > 0 ? `Fix the ${plural(blockerCount, 'blocker')} listed above first.`
    : nothingToSend ? 'Nothing has changed since the last publish. Use Download again for that export.'
    : exp.sendCount === 0 ? 'No contact has an email address in the uploaded files, so there is nothing to export.'
    : null;

  const run = async () => {
    setBusy(true);
    setMessage(null);
    const res = await publish(next, everPublished ? change.changedKeys : null);
    if (!res.ok) { setBusy(false); setConfirming(false); setMessage(res.message); return; }
    try { await downloadIcontactZip(exp); setMessage(`Published. Downloaded ${exp.zipName}: ${plural(exp.sendCount, 'contact')}. Nothing was sent.`); } catch (e) {
      onError(`Published, but the download failed${e instanceof Error && e.message ? `: ${e.message}` : ''}. Use Download again.`);
    }
    setBusy(false);
    setConfirming(false);
  };
  const downloadAgain = async () => {
    if (!again) return;
    try { await downloadIcontactZip(again); setMessage(`Downloaded ${again.zipName} again: ${plural(again.sendCount, 'contact')}.`); } catch (e) {
      onError(`Couldn't make the download${e instanceof Error && e.message ? `: ${e.message}` : ''}. Try again.`);
    }
  };

  return (
    <section className="sa-card sa-publish" aria-labelledby="sa-pub-title">
      <h3 className="sa-title" id="sa-pub-title">Publish</h3>
      <p className="sa-muted">Publishing makes the files for iContact and records the plan as published. <b>Nothing is sent from Lineups</b>: you import the CSV into iContact and send the email there.</p>
      <p>
        {view === 'published' && <Badge tone="ok">{`Published ${when(meta.publishedAt)}${meta.publishedBy ? ` by ${meta.publishedBy}` : ''}`}</Badge>}
        {view === 'draft' && <Badge tone="navy">Draft</Badge>}
        {view === 'changed' && <><Badge tone="navy">{`Draft · last published ${when(meta.publishedAt)}${meta.publishedBy ? ` by ${meta.publishedBy}` : ''}`}</Badge> <Badge tone="warn">{`Changed since publish: ${plural(change.lines, 'line')}`}</Badge></>}
      </p>
      {view === 'changed' && <p className="sa-muted">{plural(change.changedKeys.length, 'contact')} would be in the next export (the next Publish exports only those).</p>}
      <p>{blockerCount > 0 ? <Badge tone="err">{`${plural(blockerCount, 'blocker')}: fix them under "What would block Publish"`}</Badge> : <Badge tone="ok">No blockers</Badge>}</p>

      <Field label="Link for 'View Sessions Live' (optional)" hint="e.g. the ScoreFlippers sessions page; leave blank for no button. Changing it does not count as a change to the plan.">
        <input className="input" type="url" inputMode="url" value={sessionsUrl} onChange={(e) => onSessionsUrl(e.target.value)} aria-invalid={urlBad ? true : undefined} />
      </Field>
      {urlBad && <p className="sa-note" role="alert">Enter a link starting with https:// (or leave it blank). Until then the email has no button.</p>}

      <div className="sa-row">
        <button type="button" className="btn primary" disabled={!!reason} onClick={() => setConfirming(true)}>Publish and download for iContact</button>
        <button type="button" className="btn ghost" disabled={!again || busy} onClick={() => void downloadAgain()}>Download again</button>
      </div>
      {reason && <p className="sa-muted">{reason}</p>}
      {!reason && exp.noEmail.length > 0 && <p className="sa-muted">{plural(exp.noEmail.length, 'club')} with no email in the uploaded files will be listed in How to use.txt, not in the CSV.</p>}
      {message && <p className="sa-note" role="status">{message}</p>}

      {confirming && (
        <Modal title="Publish and download for iContact" onClose={() => { if (!busy) setConfirming(false); }}>
          <p>{exp.update
            ? `The zip holds ${plural(exp.sendCount, 'changed contact')} (changed-contacts.csv), with the "updated" email.`
            : `The zip holds ${plural(exp.sendCount, 'contact')} (contacts.csv) and the email.`} <b>Nothing is sent from Lineups</b>: you import the CSV into iContact and send the email there.</p>
          <p className="sa-muted">The plan is recorded as published now; any later edit puts it back to draft. The zip has real email addresses, so keep it on your computer.</p>
          <div className="sa-row">
            <button type="button" className="btn primary" disabled={busy} onClick={() => void run()}>{busy ? 'Publishing…' : 'Publish and download'}</button>
            <button type="button" className="btn ghost" disabled={busy} onClick={() => setConfirming(false)}>Cancel</button>
          </div>
        </Modal>
      )}
    </section>
  );
}
