// Written for ucg-lineups. The Publish = iContact export (spec §9a): contacts.csv, changed-contacts.csv, email.html, How to use.txt.
import { describe, expect, it } from 'vitest';
import { loadFixture2026 } from '../../../src/lib/session-assignments/__fixtures__/load';
import { assignAll } from '../../../src/lib/session-assignments/assign';
import { defaultSettings } from '../../../src/lib/session-assignments/defaults';
import { buildModel } from '../../../src/lib/session-assignments/lines';
import { setLineSession } from '../../../src/lib/session-assignments/plan-state';
import { buildSnapshot, renderAssignmentEmail, type SaPublishSnapshot, type SaSnapshotLine, type SaSnapshotRecipient } from '../../../src/lib/session-assignments/publish';
import {
  assignmentLinesText, changeSummary, contactsCsv, groupContacts, icontactEmail, icontactExport, parseSnapshot, publishView,
} from '../../../src/lib/session-assignments/icontact';
import { emptyPlan } from '../../../src/lib/session-assignments/rules';
import type { SaInput } from '../../../src/lib/session-assignments/types';

const line = (o: Partial<SaSnapshotLine> = {}): SaSnapshotLine => ({
  lineId: 'l1', discipline: 'WAG', levels: 'Level 4', session: 1, day: 'Thursday', stretch: '7:00 am', start: '7:30 am', gym: 'Green', ...o,
});
const rec = (o: Partial<SaSnapshotRecipient> & { key: string }): SaSnapshotRecipient => ({
  name: o.key.toUpperCase(), independent: false, emails: [`${o.key}@x.org`], lines: [line({ lineId: `${o.key}-1` })], synchro: [], ...o,
});
const snap = (...recipients: SaSnapshotRecipient[]): SaPublishSnapshot => ({ version: 1, recipients });

/** Minimal RFC 4180 reader, to prove the CSV round-trips. */
function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; }
    else if (c === '"') q = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\r' && text[i + 1] === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; i++; }
    else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows;
}

describe('assignmentLinesText', () => {
  it('is one row per line in the email order, with athletes and synchro, in the same words as the platform plain-text email', () => {
    const r = rec({
      key: 'a', name: 'Alpha',
      lines: [
        line({ lineId: 'b', discipline: 'MAG', levels: 'Level 5', session: 2, day: 'Friday', stretch: '', start: '1:00 pm', gym: 'Red' }),
        line({ lineId: 'a', session: 1 }),
        line({ lineId: 'c', discipline: 'T&T', levels: 'Level 6', session: 1, gym: 'Green', athletes: ['Ann', 'Bo'] }),
      ],
      synchro: [{ athlete: 'Ann', partner: 'Cy', session: 2, day: 'Friday', stretch: '', start: '1:00 pm' }],
    });
    const text = assignmentLinesText(r);
    expect(text.split('\n')).toEqual([
      'WAG Level 4: Session 1, Thursday, open stretch 7:00 am, competition start 7:30 am, Green gym',
      'T&T Level 6: Session 1, Thursday, open stretch 7:00 am, competition start 7:30 am, Green gym',
      '  Athletes: Ann, Bo',
      'MAG Level 5: Session 2, Friday, open stretch TBA, competition start 1:00 pm, Red gym',
      'Synchro, Ann with Cy: Session 2, Friday, open stretch TBA, competition start 1:00 pm',
    ]);
    // every row is a row of the platform's own plain-text email
    const email = renderAssignmentEmail(r, { eventName: 'Nationals', updated: false }).text;
    text.split('\n').forEach((l) => expect(email).toContain(l));
  });
  it('turns angle brackets into spaces so a name cannot become markup in the email', () => {
    expect(assignmentLinesText({ lines: [line({ levels: 'Gold <b>x</b>' })], synchro: [] })).not.toMatch(/[<>]/);
  });
});

describe('groupContacts', () => {
  it('is one contact per address; a club with two addresses is two contacts', () => {
    const { contacts } = groupContacts(snap(rec({ key: 'a', emails: ['one@x.org', 'two@x.org'] })));
    expect(contacts.map((c) => c.email)).toEqual(['one@x.org', 'two@x.org']);
    expect(contacts[0].assignments).toBe(contacts[1].assignments);
  });
  it('two clubs sharing an address (any case) are ONE row listing both, each under its name', () => {
    const { contacts } = groupContacts(snap(
      rec({ key: 'a', name: 'Alpha', emails: ['Shared@x.org', 'a@x.org'], lines: [line({ lineId: 'a1', levels: 'Level 4' })] }),
      rec({ key: 'b', name: 'Beta', emails: ['shared@X.org'], lines: [line({ lineId: 'b1', levels: 'Level 7', session: 3 })] }),
    ));
    expect(contacts.map((c) => c.email)).toEqual(['Shared@x.org', 'a@x.org']);
    const shared = contacts[0];
    expect(shared.clubs).toEqual(['Alpha', 'Beta']);
    expect(shared.clubKeys).toEqual(['a', 'b']);
    expect(shared.assignments).toBe('Alpha:\nWAG Level 4: Session 1, Thursday, open stretch 7:00 am, competition start 7:30 am, Green gym\n\n'
      + 'Beta:\nWAG Level 7: Session 3, Thursday, open stretch 7:00 am, competition start 7:30 am, Green gym');
    expect(contacts[1].assignments).not.toContain('Beta');
    expect(contactsCsv(contacts)).toContain('Alpha & Beta');
  });
  it('a contact with no email is left out and returned separately', () => {
    const { contacts, noEmail } = groupContacts(snap(rec({ key: 'a' }), rec({ key: 'b', name: 'Beta', emails: [] })));
    expect(contacts.map((c) => c.clubKeys)).toEqual([['a']]);
    expect(noEmail.map((r) => r.name)).toEqual(['Beta']);
  });
});

describe('contactsCsv', () => {
  it('has the header Email, First Name, Club, saassignments and a blank first name', () => {
    const rows = parseCsv(contactsCsv(groupContacts(snap(rec({ key: 'a', name: 'Alpha' }))).contacts));
    expect(rows[0]).toEqual(['Email', 'First Name', 'Club', 'saassignments']);
    expect(rows[1].slice(0, 3)).toEqual(['a@x.org', '', 'Alpha']);
    expect(rows).toHaveLength(2);
  });
  it('quotes commas, quotes and line breaks so they survive a round trip', () => {
    const r = rec({ key: 'a', name: 'Club, "The Best"\nGym', lines: [line({ levels: 'Level 4, 5', gym: 'He said "hi"' }), line({ lineId: 'z', session: 2 })] });
    const csv = contactsCsv(groupContacts(snap(r)).contacts);
    const rows = parseCsv(csv);
    expect(rows).toHaveLength(2);
    expect(rows[1]).toHaveLength(4);
    expect(rows[1][2]).toBe('Club, "The Best"\nGym');
    expect(rows[1][3]).toBe(assignmentLinesText(r));
    expect(rows[1][3].split('\n')).toHaveLength(2);
    expect(rows[1][3]).toContain('He said "hi"');
    expect(csv).toContain('"Club, ""The Best""\nGym"');
  });
  it('rows end CRLF, line breaks inside a cell are bare LF, and the file ends with a CRLF', () => {
    const csv = contactsCsv(groupContacts(snap(rec({ key: 'a', lines: [line(), line({ lineId: 'q', session: 2 })] }))).contacts);
    expect(csv.endsWith('\r\n')).toBe(true);
    const body = csv.slice(csv.indexOf('\r\n') + 2);
    expect(body.replace(/\r\n$/, '')).not.toContain('\r');
    expect(body).toContain('\n');
  });
  it('a cell that starts with = + - @ is not run as a formula', () => {
    const csv = contactsCsv(groupContacts(snap(rec({ key: 'a', name: '=SUM(A1)' }))).contacts);
    expect(csv).toContain(",'=SUM(A1),");
  });
});

describe('icontactEmail', () => {
  it('is the platform email with [saclub] and [saassignments] in place, the line breaks kept by pre-line, and the platform subject', () => {
    const { subject, html } = icontactEmail({ eventName: 'UCG Nationals 2027', updated: false });
    expect(subject).toBe('Your UCG Nationals 2027 session assignments');
    expect(subject).toBe(renderAssignmentEmail(rec({ key: 'a' }), { eventName: 'UCG Nationals 2027', updated: false }).subject);
    expect(html).toContain('Hello [saclub],');
    expect(html).toMatch(/<div style="white-space:pre-line[^"]*">\[saassignments\]<\/div>/);
    expect(html).toContain('Here are your session assignments.');
    expect(html).toContain('These sessions are final unless you hear otherwise from us. If you have questions, reply to this email.');
    expect(html.startsWith('<!DOCTYPE html>')).toBe(true);
    expect(html).not.toContain('View Sessions Live');
  });
  it('adds the View Sessions Live button only for a valid https link', () => {
    expect(icontactEmail({ eventName: 'N', updated: false, sessionsUrl: 'https://example.test/live' }).html).toContain('<a href="https://example.test/live"');
    expect(icontactEmail({ eventName: 'N', updated: false, sessionsUrl: 'https://example.test/live' }).html).toContain('View Sessions Live');
    for (const bad of ['http://example.test', 'javascript:alert(1)', 'https://a b.test', '', null, undefined]) {
      expect(icontactEmail({ eventName: 'N', updated: false, sessionsUrl: bad }).html).not.toContain('View Sessions Live');
    }
  });
  it('the updated one says Updated: in the subject and that the list replaces the last email', () => {
    const { subject, html } = icontactEmail({ eventName: 'N', updated: true });
    expect(subject).toBe('Updated: Your N session assignments');
    expect(html).toContain('This list replaces it.');
  });
  it('escapes the meet name in the HTML', () => {
    expect(icontactEmail({ eventName: 'A & <B>', updated: false }).html).toContain('A &amp; &lt;B&gt;');
  });
});

describe('changeSummary', () => {
  const a = snap(rec({ key: 'a' }), rec({ key: 'b' }));
  it('with no previous snapshot nothing is "changed"', () => {
    expect(changeSummary(null, a)).toEqual({ changedKeys: [], removedKeys: [], lines: 0 });
  });
  it('an identical snapshot, or one with the rows in another order, has no change', () => {
    const b = snap(rec({ key: 'a', lines: [line({ lineId: 'x', session: 1 }), line({ lineId: 'y', session: 2 })] }));
    const shuffled = snap(rec({ key: 'a', lines: [line({ lineId: 'y', session: 2 }), line({ lineId: 'x', session: 1 })] }));
    expect(changeSummary(a, a).changedKeys).toEqual([]);
    expect(changeSummary(b, shuffled)).toEqual({ changedKeys: [], removedKeys: [], lines: 0 });
  });
  it('one line moved = one changed contact, one line', () => {
    const next = snap(rec({ key: 'a', lines: [line({ lineId: 'a-1', session: 4 })] }), rec({ key: 'b' }));
    expect(changeSummary(a, next)).toEqual({ changedKeys: ['a'], removedKeys: [], lines: 1 });
  });
  it('a new line, a dropped line and a new recipient count; a recipient that left is "removed"', () => {
    const next = snap(rec({ key: 'a', lines: [line({ lineId: 'a-1' }), line({ lineId: 'a-2', session: 2 })] }), rec({ key: 'c' }));
    expect(changeSummary(a, next)).toEqual({ changedKeys: ['a', 'c'], removedKeys: ['b'], lines: 3 });
  });
  it('an address change alone changes the contact but no line', () => {
    const next = snap(rec({ key: 'a', emails: ['new@x.org'] }), rec({ key: 'b' }));
    expect(changeSummary(a, next)).toEqual({ changedKeys: ['a'], removedKeys: [], lines: 0 });
  });
  it('synchro rows count too', () => {
    const s = { athlete: 'Ann', partner: 'Cy', session: 2, day: 'Friday', stretch: '', start: '1:00 pm' };
    const before = snap(rec({ key: 'a', synchro: [s] }));
    expect(changeSummary(before, snap(rec({ key: 'a', synchro: [{ ...s, session: 3 }] })))).toMatchObject({ changedKeys: ['a'], lines: 1 });
  });
});

describe('icontactExport: first publish', () => {
  const s = snap(rec({ key: 'a', name: 'Alpha' }), rec({ key: 'b', name: 'Beta', emails: [] }), rec({ key: 'c', name: 'Gamma', emails: ['c@x.org', 'shared@x.org'] }), rec({ key: 'd', name: 'Delta', emails: ['shared@x.org'] }));
  const e = icontactExport({ eventName: 'UCG Nationals 2027', snapshot: s });
  const file = (n: string) => e.files.find((f) => f.name === n)?.content;
  it('is contacts.csv, email.html and How to use.txt, named for the meet', () => {
    expect(e.update).toBe(false);
    expect(e.files.map((f) => f.name)).toEqual(['contacts.csv', 'email.html', 'How to use.txt']);
    expect(e.zipName).toBe('UCG Nationals 2027 - session assignments for iContact.zip');
    expect(e.subject).toBe('Your UCG Nationals 2027 session assignments');
    expect(e.list).toBe('UCG Nationals 2027 - session assignments');
  });
  it('has one row per address (the shared one once) and counts them', () => {
    const rows = parseCsv(file('contacts.csv')!);
    expect(rows.map((r) => r[0])).toEqual(['Email', 'a@x.org', 'c@x.org', 'shared@x.org']);
    expect(rows[3][2]).toBe('Gamma & Delta');
    expect(e.sendCount).toBe(3);
    expect(e.totalCount).toBe(3);
  });
  it('lists the contact with no email in How to use.txt and keeps it out of the CSV', () => {
    expect(file('contacts.csv')).not.toContain('Beta');
    const how = file('How to use.txt')!;
    expect(how).toContain('NOT in the CSV');
    expect(how).toContain('Beta');
    expect(e.noEmail).toEqual(['Beta']);
  });
  it('How to use.txt names the list, the fields, the subject and the steps, and says nothing was sent', () => {
    const how = file('How to use.txt')!;
    expect(how).toContain('"UCG Nationals 2027 - session assignments"');
    expect(how).toContain('saassignments');
    expect(how).toContain('saclub');
    expect(how).toContain('Your UCG Nationals 2027 session assignments');
    expect(how).toContain('Nothing was sent from Lineups');
    expect(how).toMatch(/1\. Import "contacts\.csv"/);
    expect(how).toContain('Send yourself a test');
    expect(how).not.toContain('changed-contacts.csv');
    expect(how).toContain('\r\n');
  });
  it('email.html has both tags', () => {
    expect(file('email.html')).toContain('[saassignments]');
    expect(file('email.html')).toContain('[saclub]');
  });
  it('with no link there is no button; with one there is', () => {
    expect(file('email.html')).not.toContain('View Sessions Live');
    expect(icontactExport({ eventName: 'N', snapshot: s, sessionsUrl: 'https://example.test/x' }).files.find((f) => f.name === 'email.html')!.content).toContain('View Sessions Live');
  });
  it('a meet name with characters that are awkward in a file name is made safe', () => {
    expect(icontactExport({ eventName: 'A/B: "C"', snapshot: s }).zipName).toBe('A-B- -C- - session assignments for iContact.zip');
    expect(icontactExport({ eventName: '', snapshot: s }).zipName).toBe('Meet - session assignments for iContact.zip');
  });
});

describe('icontactExport: re-publish', () => {
  const before = snap(rec({ key: 'a', name: 'Alpha' }), rec({ key: 'b', name: 'Beta' }), rec({ key: 'c', name: 'Gamma', emails: [] }), rec({ key: 'g', name: 'Gone' }));
  const after = snap(
    rec({ key: 'a', name: 'Alpha', lines: [line({ lineId: 'a-1', session: 5 })] }),
    rec({ key: 'b', name: 'Beta' }),
    rec({ key: 'c', name: 'Gamma', emails: [], lines: [line({ lineId: 'c-1', session: 2 })] }),
  );
  const e = icontactExport({ eventName: 'N', snapshot: after, previous: before, on: '2026-12-12' });
  const file = (n: string) => e.files.find((f) => f.name === n)?.content;
  it('adds changed-contacts.csv holding only the contacts whose lines changed', () => {
    expect(e.update).toBe(true);
    expect(e.files.map((f) => f.name)).toEqual(['contacts.csv', 'changed-contacts.csv', 'email.html', 'How to use.txt']);
    expect(parseCsv(file('changed-contacts.csv')!).map((r) => r[0])).toEqual(['Email', 'a@x.org']);
    expect(parseCsv(file('contacts.csv')!).map((r) => r[0])).toEqual(['Email', 'a@x.org', 'b@x.org']);
    expect(e.sendCount).toBe(1);
    expect(e.totalCount).toBe(2);
  });
  it('the email and the subject say updated', () => {
    expect(e.subject).toBe('Updated: Your N session assignments');
    expect(file('email.html')).toContain('Updated: Your N session assignments');
  });
  it('How to use.txt says to send changed-contacts.csv to a new list only, and names who is not emailed', () => {
    const how = file('How to use.txt')!;
    expect(how).toContain('1. Import "changed-contacts.csv" as a NEW list named "N - session assignments (updated 2026-12-12)"');
    expect(how).toContain('Updated: Your N session assignments');
    expect(how).toContain('NOT the "N - session assignments" list');
    expect(how).toContain('Gamma'); // changed, no email
    expect(how).toContain('Gone'); // removed from the plan
    expect(e.noEmail).toEqual(['Gamma']);
    expect(e.removed).toEqual(['Gone']);
    expect(e.list).toBe('N - session assignments (updated 2026-12-12)');
  });
  it('an address shared with an unchanged club is still sent, with BOTH clubs listed (the email replaces the last one)', () => {
    const b2 = snap(rec({ key: 'a', name: 'Alpha', emails: ['s@x.org'] }), rec({ key: 'b', name: 'Beta', emails: ['s@x.org'] }));
    const a2 = snap(rec({ key: 'a', name: 'Alpha', emails: ['s@x.org'], lines: [line({ lineId: 'a-1', session: 9 })] }), rec({ key: 'b', name: 'Beta', emails: ['s@x.org'] }));
    const rows = parseCsv(icontactExport({ eventName: 'N', snapshot: a2, previous: b2 }).files.find((f) => f.name === 'changed-contacts.csv')!.content);
    expect(rows).toHaveLength(2);
    expect(rows[1][2]).toBe('Alpha & Beta');
    expect(rows[1][3]).toContain('Alpha:');
    expect(rows[1][3]).toContain('Beta:');
  });
  it('nothing changed: the change file has only its header', () => {
    const none = icontactExport({ eventName: 'N', snapshot: before, previous: before });
    expect(none.sendCount).toBe(0);
    expect(parseCsv(none.files.find((f) => f.name === 'changed-contacts.csv')!.content)).toHaveLength(1);
  });
  it('the View Sessions Live link changing is NOT a change (it is not in the snapshot)', () => {
    const withLink = icontactExport({ eventName: 'N', snapshot: before, previous: before, sessionsUrl: 'https://example.test/new' });
    expect(withLink.sendCount).toBe(0);
    expect(changeSummary(before, before).lines).toBe(0);
  });
  it('stored changed keys (Download again) rebuild the same changed file without a previous snapshot', () => {
    const again = icontactExport({ eventName: 'N', snapshot: after, changedKeys: ['a'], on: '2026-12-12' });
    expect(again.update).toBe(true);
    expect(again.files.find((f) => f.name === 'changed-contacts.csv')!.content).toBe(file('changed-contacts.csv'));
    expect(icontactExport({ eventName: 'N', snapshot: after, changedKeys: null }).update).toBe(false);
  });
});

describe('parseSnapshot / publishView', () => {
  it('accepts a snapshot and refuses anything else', () => {
    expect(parseSnapshot(snap(rec({ key: 'a' })))).not.toBeNull();
    for (const bad of [null, undefined, 3, 'x', {}, { version: 2, recipients: [] }, { version: 1, recipients: [{ key: 'a' }] }]) expect(parseSnapshot(bad)).toBeNull();
  });
  it('is draft, published or changed', () => {
    const none = { changedKeys: [], removedKeys: [], lines: 0 };
    expect(publishView(false, none)).toBe('draft');
    expect(publishView(true, none)).toBe('published');
    expect(publishView(true, { ...none, lines: 1 })).toBe('changed');
    expect(publishView(true, { ...none, removedKeys: ['x'] })).toBe('changed');
  });
});

describe('on the 2026 fixture', () => {
  const fx = loadFixture2026();
  const input: SaInput = { ...fx.input, clubs: fx.input.clubs.map((c, i) => ({ ...c, email: i < 2 ? 'shared@x.org' : i === 2 ? '' : `club${i}@x.org` })) };
  const m = buildModel(input, defaultSettings());
  const plan = assignAll(m, emptyPlan(m));
  const s1 = buildSnapshot(m, plan, {});
  it('one move changes exactly one line and the export has only that contact (or the clubs sharing its address)', () => {
    const l = m.lines.find((x) => plan.assignments[x.id]?.session != null && x.clubKey === input.clubs[5].clubKey)!;
    const target = (plan.assignments[l.id].session as number) % m.sessionCount + 1;
    const s2 = buildSnapshot(m, setLineSession(plan, l.id, target), {});
    expect(changeSummary(s1, s2)).toEqual({ changedKeys: [l.clubKey], removedKeys: [], lines: 1 });
    const e = icontactExport({ eventName: 'N', snapshot: s2, previous: s1 });
    expect(e.sendCount).toBe(1);
    expect(parseCsv(e.files.find((f) => f.name === 'changed-contacts.csv')!.content)[1][0]).toBe(`club5@x.org`);
  });
  it('the shared address is one row naming both clubs; the club with no email is in How to use.txt only', () => {
    const e = icontactExport({ eventName: 'N', snapshot: s1 });
    const rows = parseCsv(e.files[0].content);
    expect(rows.filter((r) => r[0] === 'shared@x.org')).toHaveLength(1);
    expect(new Set(rows.map((r) => r[0].toLowerCase())).size).toBe(rows.length);
    const noMail = s1.recipients.find((r) => r.key === input.clubs[2].clubKey);
    expect(noMail?.emails).toEqual([]);
    expect(e.files.find((f) => f.name === 'How to use.txt')!.content).toContain(noMail!.name);
    expect(e.files[0].content).not.toContain(noMail!.name);
    // every contact's text is the platform email's rows
    s1.recipients.filter((r) => r.emails.length === 1 && r.emails[0] !== 'shared@x.org').slice(0, 5).forEach((r) => {
      const row = rows.find((x) => x[0] === r.emails[0])!;
      row[3].split('\n').forEach((t) => expect(renderAssignmentEmail(r, { eventName: 'N', updated: false }).text).toContain(t));
    });
  });
});
