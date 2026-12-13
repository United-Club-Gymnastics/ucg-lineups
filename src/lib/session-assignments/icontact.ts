// Written for ucg-lineups (no platform source; the platform emails clubs itself). Publish = the iContact export (spec §9a): nothing is
// sent from Lineups. From the snapshot of what each contact is told (publish.ts `buildSnapshot`), the previous published snapshot (if any)
// and the "View Sessions Live" link, this makes the files for one zip:
//  - `contacts.csv`: one row per ADDRESS: Email, First Name (blank: ScoreFlippers gives no first names), Club, saassignments.
//  - `changed-contacts.csv` (re-publish only): the same rows, only for contacts whose lines changed.
//  - `email.html`: the platform's assignment email with `[saclub]` and `[saassignments]` where each contact's details go.
//  - `How to use.txt`: list name, field names, subject, steps.
// `saassignments` is plain text, one line per row, in the platform's email order. iContact custom fields are text, so the line breaks
// are real newlines inside a quoted CSV cell, and the email wraps the tag in `white-space:pre-line` so they show as breaks.
// Pure: no DOM, no Firebase. Reuses publish.ts for the snapshot, the diff and the email wording; only the packaging is new.
import { csvLine, fileSafe } from '../icontact-export';
import { renderEmail } from '../email/email-layout';
import {
  changedRecipientKeys, canonicalJson, sortedSnapshotLines, validSessionsUrl,
  type SaPublishSnapshot, type SaSnapshotLine, type SaSnapshotRecipient, type SaSnapshotSynchro,
} from './publish';

/** The iContact custom fields this export needs (text type). */
export const SA_FIELD_ASSIGNMENTS = 'saassignments';
export const SA_FIELD_CLUB = 'saclub';
export const SA_ICONTACT_FIELDS = [SA_FIELD_CLUB, SA_FIELD_ASSIGNMENTS];

export interface IcontactFile { name: string; content: string }

/** A published snapshot read back from the stored doc, or null when it is missing or not shaped like one. */
export function parseSnapshot(raw: unknown): SaPublishSnapshot | null {
  if (!raw || typeof raw !== 'object') return null;
  const s = raw as { version?: unknown; recipients?: unknown };
  if (s.version !== 1 || !Array.isArray(s.recipients)) return null;
  const ok = s.recipients.every((r) => r && typeof r === 'object' && typeof (r as SaSnapshotRecipient).key === 'string'
    && Array.isArray((r as SaSnapshotRecipient).lines) && Array.isArray((r as SaSnapshotRecipient).synchro) && Array.isArray((r as SaSnapshotRecipient).emails));
  return ok ? (raw as SaPublishSnapshot) : null;
}

// ---------- what changed ----------

export interface ChangeSummary {
  /** Recipient keys (clubs / independents) whose lines, synchro or emails differ from the previous snapshot, or that are new. */
  changedKeys: string[];
  /** Recipients that were in the previous snapshot and are not now (nobody is told). */
  removedKeys: string[];
  /** Lines (and synchro rows) added, removed or different, counted once each; an emails-only change counts 0 lines. */
  lines: number;
}

const lineKey = (l: SaSnapshotLine): string => `L:${l.lineId}`;
const synchroKey = (s: SaSnapshotSynchro): string => `S:${s.athlete}|${s.partner}`;

/** How the plan as it is now differs from the last published snapshot. With no previous snapshot nothing is "changed". */
export function changeSummary(prev: SaPublishSnapshot | null | undefined, next: SaPublishSnapshot): ChangeSummary {
  if (!prev) return { changedKeys: [], removedKeys: [], lines: 0 };
  const { changed, removed } = changedRecipientKeys(prev, next);
  const items = (s: SaPublishSnapshot): Map<string, string> => {
    const m = new Map<string, string>();
    for (const r of s.recipients) {
      r.lines.forEach((l) => m.set(`${r.key}|${lineKey(l)}`, canonicalJson(l)));
      r.synchro.forEach((x) => m.set(`${r.key}|${synchroKey(x)}`, canonicalJson(x)));
    }
    return m;
  };
  const a = items(prev);
  const b = items(next);
  let lines = 0;
  for (const [k, v] of b) if (a.get(k) !== v) lines++;
  for (const k of a.keys()) if (!b.has(k)) lines++;
  return { changedKeys: changed, removedKeys: removed, lines };
}

// ---------- a contact's text ----------

const whenText = (x: { day: string; stretch: string; start: string }): string => `${x.day}, open stretch ${x.stretch || 'TBA'}, competition start ${x.start}`;
/** iContact puts the field into HTML as it is, so angle brackets in a name must not become markup. */
const plain = (s: string): string => s.replace(/[<>]/g, ' ');

/** One club's lines as plain text, one per row, in the same order and wording as the platform's plain-text email. */
export function assignmentLinesText(r: Pick<SaSnapshotRecipient, 'lines' | 'synchro'>): string {
  const rows = [
    ...sortedSnapshotLines(r.lines).flatMap((l) => [
      `${l.discipline} ${l.levels}: Session ${l.session}, ${whenText(l)}, ${l.gym} gym`,
      ...(l.athletes?.length ? [`  Athletes: ${l.athletes.join(', ')}`] : []),
    ]),
    ...[...r.synchro].sort((a, b) => a.session - b.session).map((s) => `Synchro, ${s.athlete} with ${s.partner}: Session ${s.session}, ${whenText(s)}`),
  ];
  return plain(rows.join('\n'));
}

export interface IcontactContact {
  /** As first written in the uploaded files. */
  email: string;
  /** Every club / independent that lists this address, by name. */
  clubs: string[];
  clubKeys: string[];
  /** The `saassignments` value: one club's lines, or, for an address shared by several clubs, each club's name then its lines. */
  assignments: string;
}

/** One contact per ADDRESS (case-insensitive), in the order the clubs appear in the snapshot. Two clubs sharing an address are one
 *  contact listing both. Recipients with no address are returned separately: they are not in the CSV. */
export function groupContacts(snapshot: SaPublishSnapshot): { contacts: IcontactContact[]; noEmail: SaSnapshotRecipient[] } {
  const byEmail = new Map<string, { email: string; recipients: SaSnapshotRecipient[] }>();
  const noEmail: SaSnapshotRecipient[] = [];
  for (const r of snapshot.recipients) {
    if (!r.emails.length) { noEmail.push(r); continue; }
    for (const e of r.emails) {
      const k = e.toLowerCase();
      const c = byEmail.get(k) ?? byEmail.set(k, { email: e, recipients: [] }).get(k)!;
      if (!c.recipients.includes(r)) c.recipients.push(r);
    }
  }
  const contacts = [...byEmail.values()].map((c): IcontactContact => ({
    email: c.email,
    clubs: c.recipients.map((r) => r.name),
    clubKeys: c.recipients.map((r) => r.key),
    assignments: c.recipients.length === 1
      ? assignmentLinesText(c.recipients[0])
      : c.recipients.map((r) => `${plain(r.name)}:\n${assignmentLinesText(r)}`).join('\n\n'),
  }));
  return { contacts, noEmail };
}

const HEADER = ['Email', 'First Name', 'Club', SA_FIELD_ASSIGNMENTS];

/** CSV text (rows end CRLF as the other iContact exports; line breaks INSIDE a cell are bare LF in a quoted cell). */
export function contactsCsv(contacts: IcontactContact[]): string {
  const rows = [csvLine(HEADER), ...contacts.map((c) => csvLine([c.email, '', plain(c.clubs.join(' & ')), c.assignments]))];
  return rows.join('\r\n') + '\r\n';
}

// ---------- the email ----------

const OUTRO_1 = 'These sessions are final unless you hear otherwise from us.';
const OUTRO_2 = 'If you have questions, reply to this email.';

/** The platform's assignment email with the merge tags in it. The subject is the platform's. */
export function icontactEmail(opts: { eventName: string; updated: boolean; sessionsUrl?: string | null }): { subject: string; html: string } {
  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const subject = `${opts.updated ? 'Updated: ' : ''}Your ${opts.eventName} session assignments`;
  const intro = opts.updated ? 'Your session assignments have changed since the last email we sent. This list replaces it.' : 'Here are your session assignments.';
  const bodyHtml = `<p style="margin:0 0 12px;">Hello [${SA_FIELD_CLUB}],</p><p style="margin:0 0 12px;">${esc(intro)}</p>`
    + `<div style="white-space:pre-line;font-size:14px;line-height:1.7;color:#1E2B38;margin:12px 0;">[${SA_FIELD_ASSIGNMENTS}]</div>`
    + `<p style="margin:12px 0 0;">${esc(OUTRO_1)} ${esc(OUTRO_2)}</p>`;
  const link = validSessionsUrl(opts.sessionsUrl);
  const body = renderEmail({ heading: esc(subject), bodyHtml, ...(link ? { cta: { text: 'View Sessions Live', href: esc(link) } } : {}) });
  const html = `<!DOCTYPE html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n<title>${esc(subject)}</title>\n</head>\n<body style="margin:0;padding:0;">\n${body}\n</body>\n</html>\n`;
  return { subject, html };
}

// ---------- the export ----------

export interface IcontactExportInput {
  eventName: string;
  /** What each contact is told now (the snapshot being published). */
  snapshot: SaPublishSnapshot;
  /** The last published snapshot; null / absent on the first publish. */
  previous?: SaPublishSnapshot | null;
  /** The changed recipient keys, when they were stored at publish time (Download again). Wins over a diff against `previous`. */
  changedKeys?: string[] | null;
  /** Re-publish: keys that left the plan (named in How to use.txt). Only used with `previous`. */
  removedKeys?: string[];
  sessionsUrl?: string | null;
  /** YYYY-MM-DD, for the update list's name. */
  on?: string;
}

export interface IcontactExport {
  files: IcontactFile[];
  zipName: string;
  /** True for a re-publish: the zip has changed-contacts.csv and the "updated" email. */
  update: boolean;
  subject: string;
  list: string;
  /** Rows in the CSV that is to be sent (changed-contacts.csv on a re-publish, contacts.csv otherwise). */
  sendCount: number;
  /** Rows in contacts.csv. */
  totalCount: number;
  /** Club / independent names with no address (not in any CSV). */
  noEmail: string[];
  removed: string[];
}

export function icontactExport(input: IcontactExportInput): IcontactExport {
  const base = fileSafe(input.eventName) || 'Meet';
  const meet = input.eventName || 'Meet';
  const { contacts, noEmail } = groupContacts(input.snapshot);
  const summary = input.previous ? changeSummary(input.previous, input.snapshot) : null;
  const changedKeys = input.changedKeys ?? summary?.changedKeys ?? null;
  const update = changedKeys !== null;
  const changedSet = new Set(changedKeys ?? []);
  const changed = update ? contacts.filter((c) => c.clubKeys.some((k) => changedSet.has(k))) : contacts;
  const noEmailSent = update ? noEmail.filter((r) => changedSet.has(r.key)) : noEmail;
  const prevName = new Map((input.previous?.recipients ?? []).map((r) => [r.key, r.name]));
  const removed = (input.removedKeys ?? summary?.removedKeys ?? []).map((k) => prevName.get(k) ?? k);
  const { subject, html } = icontactEmail({ eventName: meet, updated: update, sessionsUrl: input.sessionsUrl });
  const list = `${meet} - session assignments`;
  const sendList = update ? `${list} (updated${input.on ? ` ${input.on}` : ''})` : list;
  const sendFile = update ? 'changed-contacts.csv' : 'contacts.csv';

  const fieldSteps = [
    `Before importing: iContact needs these two custom fields (type Text; the names must match exactly). Add them if they aren't there yet:`,
    `     ${SA_FIELD_CLUB} (the club's name) and ${SA_FIELD_ASSIGNMENTS} (that contact's sessions, one per line)`,
    '',
  ];
  const mapStep = `Match Email and First Name to iContact's fields, the "Club" column to ${SA_FIELD_CLUB} and the "${SA_FIELD_ASSIGNMENTS}" column to ${SA_FIELD_ASSIGNMENTS}.`;
  const noEmailLines = noEmailSent.length
    ? [`No email address in the uploaded files, so NOT in the CSV and not emailed (tell them another way): ${noEmailSent.map((r) => r.name).join('; ')}`, '']
    : [];
  const howTo = (update ? [
    `${meet}: session assignments CHANGED since the last export, for iContact. Nothing was sent from Lineups.`,
    '',
    `${changed.length} contact${changed.length === 1 ? '' : 's'} to email now (${sendFile}). Send ONLY to them: everyone else's sessions are unchanged.`,
    '',
    ...fieldSteps,
    `1. Import "${sendFile}" as a NEW list named "${sendList}". ${mapStep} (An address already in iContact keeps its contact and gets the new ${SA_FIELD_ASSIGNMENTS} text.)`,
    `2. Make a new message, paste in the HTML from "email.html", and use this subject:`,
    `     ${subject}`,
    `3. Send yourself a test: the sessions should show one per line. Then schedule it to the "${sendList}" list only, NOT the "${list}" list.`,
    '',
    `"contacts.csv" is the full current list (${contacts.length} contacts), only for starting over; don't send it.`,
    '',
    ...noEmailLines,
    ...(removed.length ? [`No longer in the plan, so not emailed: ${removed.join('; ')}`, ''] : []),
  ] : [
    `${meet}: session assignments for iContact. Nothing was sent from Lineups.`,
    '',
    `${contacts.length} contact${contacts.length === 1 ? '' : 's'} to email (${sendFile}): one per email address. An address shared by two clubs is one contact listing both clubs.`,
    '',
    ...fieldSteps,
    `1. Import "${sendFile}" as a new list named "${list}". ${mapStep}`,
    `2. Make a new message, paste in the HTML from "email.html", and use this subject:`,
    `     ${subject}`,
    `3. Send yourself a test: the sessions should show one per line. Then schedule it to the "${list}" list.`,
    '',
    ...noEmailLines,
  ]).concat(['The files hold real club addresses: keep them on your computer.', 'If sessions change later, Publish again in Lineups: the next zip has only the contacts whose sessions changed.', '']);

  const files: IcontactFile[] = [
    { name: 'contacts.csv', content: contactsCsv(contacts) },
    ...(update ? [{ name: 'changed-contacts.csv', content: contactsCsv(changed) }] : []),
    { name: 'email.html', content: html },
    { name: 'How to use.txt', content: howTo.join('\r\n') },
  ];
  return { files, zipName: `${base} - session assignments for iContact.zip`, update, subject, list: sendList, sendCount: changed.length, totalCount: contacts.length, noEmail: noEmailSent.map((r) => r.name), removed };
}

// ---------- the Publish card's status ----------

export type PublishView = 'draft' | 'published' | 'changed';

/** Draft: never published. Changed: the plan differs from the last publish (the card shows "Changed since publish: N lines"). Published:
 *  the stored status says so, or the plan came back to what was published (a save flips the stored status to draft even when it changes
 *  nothing, and the platform reads that as published too). */
export function publishView(everPublished: boolean, change: ChangeSummary): PublishView {
  if (!everPublished) return 'draft';
  return change.lines > 0 || change.changedKeys.length > 0 || change.removedKeys.length > 0 ? 'changed' : 'published';
}
