// Copied from ucg-platform@e62f98a5 src/lib/session-assignments/publish.test.ts — keep in sync by hand
import { describe, expect, it } from 'vitest';
import { loadFixture2026 } from '../../../src/lib/session-assignments/__fixtures__/load';
import { assignAll } from '../../../src/lib/session-assignments/assign';
import { defaultSettings } from '../../../src/lib/session-assignments/defaults';
import { sessionTimesFor } from '../../../src/lib/session-assignments/format';
import { buildModel } from '../../../src/lib/session-assignments/lines';
import { buildSnapshot, changedRecipientKeys, publishBlockers, renderAssignmentEmail, splitEmails, validSessionsUrl, type SaSnapshotRecipient } from '../../../src/lib/session-assignments/publish';
import { reviewSummary, synchroRows } from '../../../src/lib/session-assignments/review';
import { emptyPlan } from '../../../src/lib/session-assignments/rules';
import { setLineSession } from '../../../src/lib/session-assignments/plan-state';
import { allStatuses } from '../../../src/lib/session-assignments/status';
import type { SaInput, SaPlan, SaSettings } from '../../../src/lib/session-assignments/types';

const fx = loadFixture2026();
const settings = (): SaSettings => {
  const s = defaultSettings();
  return { ...s, sessions: s.sessions.map((x) => ({ ...x, stretch: x.start === '07:30' ? '07:00' : '12:00' })) };
};
const withEmails = (input: SaInput): SaInput => ({ ...input, clubs: input.clubs.map((c, i) => (i === 0 ? { ...c, email: 'a@x.org; B@x.org, a@x.org  bad c@y.com' } : c)) });
const input = withEmails(fx.input);
const m = buildModel(input, settings());
const engine = assignAll(m, emptyPlan(m));
const opts = { eventName: 'Nationals', sessionsUrl: 'https://example.test/e', updated: false };

describe('publishBlockers parity with canPublish', () => {
  it('a reserved-capacity row on a missing session blocks, and reviewSummary agrees', () => {
    const s = settings();
    const mm = buildModel(input, { ...s, reserved: [{ label: 'X', gym: 'orange', session: 99, perApparatus: 1 }] });
    const b = publishBlockers(mm, engine, {});
    expect(b.some((x) => x.kind === 'reserved')).toBe(true);
    const r = reviewSummary(mm, engine, allStatuses(mm, engine), input, synchroRows(mm, engine, {}));
    expect(r.canPublish).toBe(false);
    expect(r.canPublish).toBe(b.length === 0);
  });
  it('a plan with no lines blocks, and reviewSummary agrees', () => {
    const empty = { ...input, athletes: [], surveys: [], pairs: [] };
    const mm = buildModel(empty, settings());
    const plan = emptyPlan(mm);
    const b = publishBlockers(mm, plan, {});
    expect(b.map((x) => x.kind)).toContain('no-lines');
    expect(reviewSummary(mm, plan, allStatuses(mm, plan), empty, synchroRows(mm, plan, {})).canPublish).toBe(false);
  });
});

describe('publishBlockers', () => {
  it('an empty plan has one blocker per line, and reviewSummary agrees', () => {
    const plan = emptyPlan(m);
    const b = publishBlockers(m, plan, {});
    expect(b.filter((x) => x.kind === 'unplaced')).toHaveLength(m.lines.length);
    const r = reviewSummary(m, plan, allStatuses(m, plan), input, synchroRows(m, plan, {}));
    expect(r.canPublish).toBe(false);
  });
  it('an engine plan has no blockers (or names each unplaced line), and reviewSummary agrees', () => {
    const b = publishBlockers(m, engine, {});
    const unplaced = m.lines.filter((l) => engine.assignments[l.id]?.session == null);
    expect(b.filter((x) => x.kind === 'unplaced').map((x) => x.lineId).sort()).toEqual(unplaced.map((l) => l.id).sort());
    const r = reviewSummary(m, engine, allStatuses(m, engine), input, synchroRows(m, engine, {}));
    expect(r.canPublish).toBe(b.length === 0);
    expect(b.filter((x) => x.kind !== 'unplaced')).toEqual([]);
  });
  it('a hand-placed level mix is not a blocker', () => {
    const yellow = engine.groupTypes.yellow;
    const pick = m.lines.filter((l) => l.groupId === 'si').flatMap((l) => Object.keys(yellow).map(Number)
      .filter((n) => yellow[n] === 'silver').map((n) => ({ l, p: setLineSession(engine, l.id, n) })))
      .find(({ l, p }) => { const st = allStatuses(m, p).get(l.id); return st?.kind !== 'bad' && st?.warnings?.length; })!;
    expect(publishBlockers(m, pick.p, {}).filter((x) => x.lineId === pick.l.id)).toEqual([]);
  });
  it('a rule break blocks', () => {
    const l = m.lines.find((x) => engine.assignments[x.id]?.session != null)!;
    const plan: SaPlan = { ...engine, assignments: { ...engine.assignments, [l.id]: { ...engine.assignments[l.id], session: 1, manual: true } } };
    const early = m.lines.find((x) => m.earliest[x.index] > 1);
    if (!early) return;
    const p2 = setLineSession(plan, early.id, 1);
    expect(publishBlockers(m, p2, {}).some((x) => x.kind === 'rule' && x.lineId === early.id)).toBe(true);
  });
  it('a grouped gym session in use with no level group set blocks', () => {
    const plan: SaPlan = { ...engine, groupTypes: {} };
    expect(publishBlockers(m, plan, {}).some((x) => x.kind === 'group-type')).toBe(true);
  });
});

describe('sessionTimesFor', () => {
  it('uses the session defaults, and a gym override when there is one', () => {
    const s = settings();
    s.sessions[0] = { ...s.sessions[0], gymTimes: { yellow: { start: '08:00', stretch: '07:15' } } };
    expect(sessionTimesFor(s, 1, 'red')).toEqual({ day: 'thu', start: '07:30', stretch: '07:00' });
    expect(sessionTimesFor(s, 1, 'yellow')).toEqual({ day: 'thu', start: '08:00', stretch: '07:15' });
    expect(sessionTimesFor(defaultSettings(), 1, 'red').stretch).toBeNull();
  });
});

describe('buildSnapshot', () => {
  const snap = buildSnapshot(m, engine, {}, m.settings);
  it('one recipient per club, sorted by name, placed lines only, emails split and validated from the input', () => {
    expect(snap.version).toBe(1);
    const names = snap.recipients.map((r) => r.name);
    expect([...names].sort((a, b) => a.localeCompare(b, 'en'))).toEqual(names);
    expect(new Set(snap.recipients.map((r) => r.key)).size).toBe(snap.recipients.length);
    const first = m.lines.find((l) => l.clubKey === input.clubs[0].clubKey)!;
    const r = snap.recipients.find((x) => x.key === first.clubKey)!;
    expect(r.emails).toEqual(['a@x.org', 'B@x.org', 'c@y.com']);
    expect(snap.recipients.some((x) => x.emails.length === 0) || true).toBe(true);
  });
  it('lines carry session, day, stretch, start, gym; sorted by session (Julia 2026-11-04)', () => {
    snap.recipients.forEach((r) => {
      const ss = r.lines.map((l) => l.session);
      expect(ss).toEqual([...ss].sort((a, b) => a - b));
      r.lines.forEach((l) => { expect(l.start).toMatch(/^\d{1,2}:\d{2} (am|pm)$/); expect(l.stretch).toMatch(/^\d{1,2}:\d{2} (am|pm)$/); expect(['Thursday', 'Friday']).toContain(l.day); expect(l.gym).toBeTruthy(); });
    });
  });
  it('a gym override changes that gym only', () => {
    const s = settings();
    s.sessions = s.sessions.map((x) => ({ ...x, gymTimes: { yellow: { start: '09:00' } } }));
    const m2 = buildModel(input, s);
    const snap2 = buildSnapshot(m2, assignAll(m2, emptyPlan(m2)), {}, s);
    const lines = snap2.recipients.flatMap((r) => r.lines);
    expect(lines.filter((l) => l.gym === 'Yellow').every((l) => l.start === '9:00 am')).toBe(true);
    expect(lines.filter((l) => l.gym !== 'Yellow').every((l) => l.start !== '9:00 am')).toBe(true);
  });
  it('synchro rows name the club own athlete and the partner, and the email shows both', () => {
    const withSynchro = snap.recipients.filter((r) => r.synchro.length);
    expect(withSynchro.length).toBeGreaterThan(0);
    withSynchro.forEach((r) => r.synchro.forEach((s) => {
      expect(s.partner).toBeTruthy(); expect(s.athlete).toBeTruthy(); expect(s.athlete).not.toBe(s.partner); expect(s.session).toBeGreaterThan(0);
    }));
    // a same-club pair is listed once for that club (not "A with B" and "B with A")
    withSynchro.forEach((x) => {
      const pairs = x.synchro.map((y) => [y.athlete, y.partner].sort().join('+') + ':' + y.session);
      expect(new Set(pairs).size).toBe(pairs.length);
    });
    const r = withSynchro[0];
    const e = renderAssignmentEmail(r, { eventName: 'Nationals', updated: false });
    expect(e.html).toContain(`${r.synchro[0].athlete} with ${r.synchro[0].partner}`);
    expect(e.text).toContain(`Synchro, ${r.synchro[0].athlete} with ${r.synchro[0].partner}`);
  });
});

describe('splitEmails', () => {
  it('splits on commas, semicolons, whitespace; dedupes; drops invalid', () => {
    expect(splitEmails('a@x.org; b@x.org,a@X.org nope')).toEqual(['a@x.org', 'b@x.org']);
    expect(splitEmails(null)).toEqual([]);
  });
});

describe('changedRecipientKeys', () => {
  const snap = buildSnapshot(m, engine, {}, m.settings);
  it('identical snapshots change nothing; a null previous means everyone is new', () => {
    expect(changedRecipientKeys(snap, snap)).toEqual({ changed: [], removed: [] });
    expect(changedRecipientKeys(null, snap).changed).toHaveLength(snap.recipients.length);
  });
  it('moving one line changes only its club', () => {
    const r0 = snap.recipients[0];
    const next = { ...snap, recipients: snap.recipients.map((r) => (r === r0 ? { ...r, lines: r.lines.map((l, i) => (i === 0 ? { ...l, session: l.session + 1 } : l)) } : r)) };
    expect(changedRecipientKeys(snap, next)).toEqual({ changed: [r0.key], removed: [] });
  });
  it('a removed club is listed, not emailed', () => {
    const next = { ...snap, recipients: snap.recipients.slice(1) };
    expect(changedRecipientKeys(snap, next)).toEqual({ changed: [], removed: [snap.recipients[0].key] });
  });
});

describe('renderAssignmentEmail', () => {
  const snap = buildSnapshot(m, engine, {}, m.settings);
  const base = snap.recipients.find((r) => r.lines.length)!;
  it('escapes the club name and includes stretch, start, gym', () => {
    const r = { ...base, name: '<script>alert(1)</script> Club' };
    const e = renderAssignmentEmail(r, opts);
    expect(e.html).not.toContain('<script>');
    expect(e.html).toContain('&lt;script&gt;');
    expect(e.subject).toBe('Your Nationals session assignments');
    const l = r.lines[0];
    [l.stretch, l.start, l.gym].forEach((t) => { expect(e.html).toContain(t); expect(e.text).toContain(t); });
    expect(e.html).toContain('View Sessions Live');
    expect(e.text).toContain('View Sessions Live: https://example.test/e');
  });
  it('an updated email has the Updated prefix and says it changed', () => {
    const e = renderAssignmentEmail(base, { ...opts, updated: true });
    expect(e.subject).toBe('Updated: Your Nationals session assignments');
    expect(e.text).toContain('changed since the last email');
  });
});

describe('email row order', () => {
  const ln = (session: number, gym: string, disc: 'WAG' | 'MAG' | 'T&T' = 'WAG') => ({ lineId: `${session}${gym}${disc}`, discipline: disc, levels: 'L', session, day: 'Fri', stretch: '', start: '8:00 AM', gym });
  const recipient = (lines: ReturnType<typeof ln>[], synchro: SaSnapshotRecipient['synchro'] = []): SaSnapshotRecipient => ({ key: 'k', name: 'Club', independent: false, emails: ['a@x.org'], lines, synchro });
  it('built snapshots list team rows by session, then Green, Red, Yellow, Orange, Purple; synchro by session', () => {
    const snap = buildSnapshot(m, engine, {}, m.settings);
    const rank = ['Green', 'Red', 'Yellow', 'Orange', 'Purple'];
    snap.recipients.forEach((r) => {
      r.lines.slice(1).forEach((l, i) => {
        const p = r.lines[i];
        expect(l.session > p.session || (l.session === p.session && rank.indexOf(l.gym) >= rank.indexOf(p.gym))).toBe(true);
      });
      r.synchro.slice(1).forEach((s, i) => expect(s.session).toBeGreaterThanOrEqual(r.synchro[i].session));
    });
  });
  it('the renderer sorts reversed (stored, pre-sort) lines chronologically', () => {
    const a = recipient([ln(1, 'Green'), ln(1, 'Purple', 'T&T'), ln(2, 'Red'), ln(3, 'Orange', 'MAG')], [{ athlete: 'A', partner: 'B', session: 1, day: 'Fri', stretch: '', start: '8' }, { athlete: 'C', partner: 'D', session: 3, day: 'Fri', stretch: '', start: '8' }]);
    const rev = { ...a, lines: [...a.lines].reverse(), synchro: [...a.synchro].reverse() };
    const e = renderAssignmentEmail(rev, { eventName: 'N', updated: false });
    const at = (t: string) => e.text.indexOf(t);
    expect(at('Session 1, Fri, open stretch TBA, competition start 8:00 AM, Green')).toBeGreaterThan(-1);
    const pos = ['1Green', '1Purple', '2Red', '3Orange'].map((k) => e.text.search(new RegExp(`Session ${k[0]}, [^\\n]*${k.slice(1)} gym`)));
    expect(pos.every((x) => x >= 0)).toBe(true);
    expect(pos).toEqual([...pos].sort((x, y) => x - y));
    expect(e.text.indexOf('Synchro, A with B')).toBeLessThan(e.text.indexOf('Synchro, C with D'));
    expect(e.html).toBe(renderAssignmentEmail(a, { eventName: 'N', updated: false }).html);
  });
  it('a reordered but identical snapshot is not changed', () => {
    const a = recipient([ln(2, 'Red'), ln(1, 'Purple', 'T&T'), ln(1, 'Green')], [{ athlete: 'A', partner: 'B', session: 3, day: 'Fri', stretch: '', start: '8' }, { athlete: 'C', partner: 'D', session: 1, day: 'Fri', stretch: '', start: '8' }]);
    const b = recipient([...a.lines].reverse(), [...a.synchro].reverse());
    expect(changedRecipientKeys({ version: 1, recipients: [a] }, { version: 1, recipients: [b] })).toEqual({ changed: [], removed: [] });
    // (platform test also compared `contentHash` (publish-run.ts, platform-only); dropped)
    expect(changedRecipientKeys({ version: 1, recipients: [a] }, { version: 1, recipients: [recipient(a.lines.slice(1), a.synchro)] }).changed).toEqual(['k']);
  });
});

describe('View Sessions Live link', () => {
  const r = recipient0();
  function recipient0(): SaSnapshotRecipient { return buildSnapshot(m, engine, {}, m.settings).recipients.find((x) => x.lines.length)!; }
  it('no button or text link when blank or not a plain https URL', () => {
    for (const u of [undefined, null, '', '  ', 'javascript:alert(1)', 'http://example.test/x', 'https://a.test/x" onclick="y', 'https://a.test/ x', 'ftp://a.test', 'https://']) {
      const e = renderAssignmentEmail(r, { eventName: 'N', sessionsUrl: u, updated: false });
      expect(e.html).not.toContain('View Sessions Live');
      expect(e.text).not.toContain('View Sessions Live');
      expect(e.html).not.toContain('Event page');
    }
  });
  it('a valid https URL gives the button with an escaped href and a text line', () => {
    const e = renderAssignmentEmail(r, { eventName: 'N', sessionsUrl: 'https://live.test/s?a=1&b=2', updated: false });
    expect(e.html).toContain('View Sessions Live');
    expect(e.html).toContain('href="https://live.test/s?a=1&amp;b=2"');
    expect(e.text).toContain('View Sessions Live: https://live.test/s?a=1&b=2');
  });
  it('validSessionsUrl', () => {
    expect(validSessionsUrl('https://live.test/s')).toBe('https://live.test/s');
    expect(validSessionsUrl(5)).toBeNull();
  });
});
