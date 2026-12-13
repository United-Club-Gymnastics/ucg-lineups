// Copied from ucg-platform@e62f98a5 supabase/functions/_shared/session-assignments/publish.ts — keep in sync by hand
// Shared with the publish-session-assignments edge function (Deno) and the Review tab: keep this file pure (no DOM, no Node, no Deno, no import.meta).
// Publish (spec §7): what blocks it, the snapshot of what each club/independent is told, which recipients changed since the
// last Publish, and the assignment email. Recipient emails come ONLY from the model input (the uploaded club files).
import { renderEmail } from '../email/email-layout';
import { DAY_LABELS, fmtStart, sessionTimesFor } from './format';
import { createWork, groupedGymIndexes, isLegalAt, problemsAt } from './rules';
import { pairKey, synchroPlan } from './synchro';
import type { SaDiscipline, SaModel, SaPlan, SaSettings, SaSynchroResult } from './types';

// ucg-platform `supabase/functions/_shared/sanction-emails.ts` `esc`, copied here because that file is platform-only.
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export interface SaSynchroRow extends SaSynchroResult { key: string; hand: boolean; waiting: boolean }

/** The engine's synchro result with any hand-picked session applied. `waiting` = a partner's T&T line isn't placed yet. */
export function synchroRows(m: SaModel, plan: SaPlan, picks: Record<string, number>): SaSynchroRow[] {
  return synchroPlan(m, plan).map((r) => {
    const key = pairKey(r.a, r.b);
    const pick = picks[key];
    const waiting = r.sessionA === null || r.sessionB === null;
    if (pick && pick >= 1 && pick <= m.sessionCount) return { ...r, key, session: pick, own: pick === r.sessionA && pick === r.sessionB, hand: true, waiting };
    return { ...r, key, hand: false, waiting };
  });
}

// ---------- blockers ----------

export interface PublishBlocker { kind: 'unplaced' | 'rule' | 'synchro' | 'group-type' | 'reserved' | 'no-lines' | 'host' | 'combo' | 'stale-input'; lineId?: string; message: string }

export interface ReservedIssue { index: number; label: string; text: string }

/** Reserved-capacity rows that point at a gym or session the event doesn't have (the engine ignores such a row and warns). */
export function reservedIssues(settings: SaSettings): ReservedIssue[] {
  const out: ReservedIssue[] = [];
  settings.reserved.forEach((r, index) => {
    const label = r.label || 'Reserved capacity';
    if (!settings.sessions.some((x) => x.number === r.session)) out.push({ index, label, text: `${label}: Session ${r.session} is not on this event, so its routines are not counted. Choose a session that exists.` });
    else if (!settings.gyms.some((g) => g.id === r.gym)) out.push({ index, label, text: `${label}: its gym is not set up, so its routines are not counted.` });
  });
  return out;
}

/** Same set the Review tab treats as blocking, from already-built synchro rows. */
export function publishBlockersFrom(m: SaModel, plan: SaPlan, synchro: SaSynchroRow[]): PublishBlocker[] {
  const w = createWork(m, plan);
  const out: PublishBlocker[] = [];
  if (m.lines.length === 0) out.push({ kind: 'no-lines', message: 'The plan has no lines to publish.' });
  reservedIssues(m.settings).forEach((x) => out.push({ kind: 'reserved', message: x.text }));
  m.lines.forEach((l) => {
    const n = w.assigned[l.index];
    if (n === null) { out.push({ kind: 'unplaced', lineId: l.id, message: `${l.club} ${l.label} has no session` }); return; }
    if (!isLegalAt(w, l.index, n)) out.push({ kind: 'rule', lineId: l.id, message: `${l.club} ${l.label}: ${problemsAt(w, l.index, n).map((p) => p.text).join('; ')}` });
  });
  synchro.filter((p) => !p.waiting && p.session === null).forEach((p) => out.push({ kind: 'synchro', message: `Synchro pair ${p.a} and ${p.b} has no session` }));
  out.push(...groupTypeBlockers(m, plan));
  return out;
}

/** A grouped gym (Yellow) session in use whose level-group type is unset. */
export function groupTypeBlockers(m: SaModel, plan: SaPlan): PublishBlocker[] {
  const w = createWork(m, plan);
  const out: PublishBlocker[] = [];
  for (const gi of groupedGymIndexes(m)) {
    const used = new Set<number>();
    m.lines.forEach((l) => { const n = w.assigned[l.index]; if (l.gymIndex === gi && l.groupId !== null && n !== null) used.add(n); });
    [...used].sort((a, b) => a - b).forEach((n) => {
      const given = plan.groupTypes[m.settings.gyms[gi].id];
      if (!given?.[n] && !m.settings.gyms[gi].groupLocks?.[n]) out.push({ kind: 'group-type', message: `${m.settings.gyms[gi].name}: Session ${n} is in use but its level group is not set. Run Assign the rest, or pick it on Sessions & gyms.` });
    });
  }
  return out;
}

export function publishBlockers(m: SaModel, plan: SaPlan, synchroPicks: Record<string, number>): PublishBlocker[] {
  return publishBlockersFrom(m, plan, synchroRows(m, plan, synchroPicks));
}

// ---------- snapshot ----------

type Disc = 'WAG' | 'MAG' | 'T&T';
export interface SaSnapshotLine { lineId: string; discipline: Disc; levels: string; session: number; day: string; stretch: string; start: string; gym: string;
  /** Only on a part of a split T&T line: the athletes in that part, by name (sorted). Absent otherwise, so unsplit snapshots hash as before. */
  athletes?: string[] }
export interface SaSnapshotSynchro { athlete: string; partner: string; session: number; day: string; stretch: string; start: string }
export interface SaSnapshotRecipient { key: string; name: string; independent: boolean; /** Platform: emails are account addresses (raw, no test override, no cap). */ account?: boolean; emails: string[]; lines: SaSnapshotLine[]; synchro: SaSnapshotSynchro[] }
export interface SaPublishSnapshot { version: 1; recipients: SaSnapshotRecipient[] }

/** Email row order within a session: Green, Red, Yellow, Orange, Purple; any other gym after them in settings order. */
const GYM_ORDER = ['green', 'red', 'yellow', 'orange', 'purple'];
const gymRank = (gymId: string, gymIndex: number): number => { const i = GYM_ORDER.indexOf(gymId); return i >= 0 ? i : GYM_ORDER.length + gymIndex; };
/** The one row comparator (snapshot build AND email render): session, gym rank, discipline, levels, then original position. */
interface LineKey { session: number; gym: number; disc: number; levels: string; i: number }
const compareLineKeys = (a: LineKey, b: LineKey): number => a.session - b.session || a.gym - b.gym || a.disc - b.disc || a.levels.localeCompare(b.levels, 'en') || a.i - b.i;
/** Chronological email order for a stored/hand-built snapshot (which may predate the sort). A snapshot line carries the gym NAME, so
 *  the colour order matches by name (case-insensitive); a gym with another name goes after the five, in its original position. */
export function sortedSnapshotLines(lines: SaSnapshotLine[]): SaSnapshotLine[] {
  const disc: Record<Disc, number> = { WAG: 0, MAG: 1, 'T&T': 2 };
  return lines.map((l, i) => ({ l, k: { session: l.session, gym: gymRank(l.gym.toLowerCase(), 0), disc: disc[l.discipline] ?? 3, levels: l.levels, i } }))
    .sort((a, b) => compareLineKeys(a.k, b.k)).map((x) => x.l);
}

const DISC_LABEL: Record<SaDiscipline, Disc> = { WAG: 'WAG', MAG: 'MAG', TNT: 'T&T' };
const DISC_ORDER: Record<SaDiscipline, number> = { WAG: 0, MAG: 1, TNT: 2 };
const EMAIL_RE = /^[^\s@,;<>()"]+@[^\s@,;<>()"]+\.[^\s@,;<>()"]+$/;

export function splitEmails(raw: string | null | undefined): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of (raw ?? '').split(/[,;\s]+/)) {
    const e = part.trim();
    if (!e || !EMAIL_RE.test(e) || seen.has(e.toLowerCase())) continue;
    seen.add(e.toLowerCase());
    out.push(e);
  }
  return out;
}

function timesText(settings: SaSettings, session: number, gymId: string): { day: string; stretch: string; start: string } {
  const t = sessionTimesFor(settings, session, gymId);
  return { day: DAY_LABELS[t.day], stretch: t.stretch ? fmtStart(t.stretch) : '', start: fmtStart(t.start) };
}

export function buildSnapshot(m: SaModel, plan: SaPlan, synchroPicks: Record<string, number>, settings: SaSettings = m.settings): SaPublishSnapshot {
  const names = settings.levelNames ?? {};
  const gymName = new Map(settings.gyms.map((g) => [g.id, g.name]));
  const byKey = new Map<string, SaSnapshotRecipient & { order: { session: number; disc: number; gym: number; levels: string; i: number }[] }>();
  const recipientOf = (clubKey: string, name: string, independent: boolean, email: string | null, account?: boolean) => {
    let r = byKey.get(clubKey);
    if (!r) { r = { key: clubKey, name, independent, ...(account ? { account: true } : {}), emails: splitEmails(email), lines: [], synchro: [], order: [] }; byKey.set(clubKey, r); }
    return r;
  };
  m.lines.forEach((l) => {
    const r = recipientOf(l.clubKey, l.club, l.independent, l.email, l.account);
    const session = plan.assignments[l.id]?.session ?? null;
    if (session === null) return;
    const levels = l.levelIds.map((id) => names[id] ?? id).join(', ');
    r.lines.push({ lineId: l.id, discipline: DISC_LABEL[l.discipline], levels, session, ...timesText(settings, session, l.gymId), gym: gymName.get(l.gymId) ?? l.gymId,
      ...(l.split ? { athletes: l.athletes.map((a) => a.name).sort((x, y) => x.localeCompare(y, 'en')) } : {}) });
    r.order.push({ session, disc: DISC_ORDER[l.discipline], gym: gymRank(l.gymId, l.gymIndex), levels, i: r.lines.length - 1 });
  });
  const personName = (lineIdx: number, pk: string): string => m.lines[lineIdx]?.athletes.find((a) => a.personKey === pk)?.name ?? pk;
  synchroRows(m, plan, synchroPicks).forEach((p, idx) => {
    if (p.session === null) return;
    const pair = m.pairs[idx];
    // [this club's line, partner's line, partner, this club's athlete]: each side's email names its own athlete and the partner
    const sides: [number, number, string, string][] = [[pair.lineA, pair.lineB, pair.b, pair.a], [pair.lineB, pair.lineA, pair.a, pair.b]];
    sides.forEach(([mine, other, partnerKey, ownKey], side) => {
      if (mine < 0) return;
      const l = m.lines[mine];
      // both partners on one club: that club gets the pair once, not once per side
      if (side === 1 && pair.lineA >= 0 && m.lines[pair.lineA].clubKey === l.clubKey) return;
      const r = recipientOf(l.clubKey, l.club, l.independent, l.email, l.account);
      const partnerLine = other >= 0 ? other : mine;
      r.synchro.push({ athlete: personName(mine, ownKey), partner: personName(partnerLine, partnerKey), session: p.session as number, ...timesText(settings, p.session as number, l.gymId) });
    });
  });
  const recipients = [...byKey.values()].map(({ order, ...r }) => {
    const lines = [...order].sort(compareLineKeys).map((o) => r.lines[o.i]);
    const synchro = [...r.synchro].sort((a, b) => a.session - b.session || a.athlete.localeCompare(b.athlete, 'en') || a.partner.localeCompare(b.partner, 'en'));
    return { ...r, lines, synchro };
  }).filter((r) => r.lines.length || r.synchro.length);
  recipients.sort((a, b) => a.name.localeCompare(b.name, 'en') || a.key.localeCompare(b.key, 'en'));
  return { version: 1, recipients };
}

/** JSON with object keys sorted at every level. A snapshot read back from Postgres jsonb has its keys reordered (jsonb sorts them), so
 *  comparing or hashing with plain JSON.stringify would call every stored recipient "changed". */
export function canonicalJson(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonicalJson).join(',')}]`;
  if (v && typeof v === 'object') {
    const o = v as Record<string, unknown>;
    return `{${Object.keys(o).filter((k) => o[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${canonicalJson(o[k])}`).join(',')}}`;
  }
  return JSON.stringify(v) ?? 'null';
}

/** What a recipient is told, as one string, with lines and synchro compared as SETS: row order is presentation only, so a re-sorted but
 *  identical snapshot is not "changed" and hashes the same. Used by the diff and the claim hash. */
export function recipientContent(r: Pick<SaSnapshotRecipient, 'lines' | 'synchro' | 'emails'>): string {
  const set = (xs: unknown[]) => xs.map(canonicalJson).sort();
  return canonicalJson([set(r.lines), set(r.synchro), r.emails]);
}

/** Recipients whose lines, synchro or emails differ from the last Publish (or are new). A recipient that disappeared is not emailed. */
export function changedRecipientKeys(prev: SaPublishSnapshot | null | undefined, next: SaPublishSnapshot): { changed: string[]; removed: string[] } {
  const before = new Map((prev?.recipients ?? []).map((r) => [r.key, recipientContent(r)]));
  const after = new Set(next.recipients.map((r) => r.key));
  return {
    changed: next.recipients.filter((r) => before.get(r.key) !== recipientContent(r)).map((r) => r.key),
    removed: [...before.keys()].filter((k) => !after.has(k)),
  };
}

// ---------- email ----------

/** The "View Sessions Live" link: only a plain https URL (no whitespace, quotes or angle brackets, parseable) is ever used; anything else is no link. */
export function validSessionsUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const v = raw.trim();
  if (!v || /[\s"'<>`\\]/.test(v) || !/^https:\/\//i.test(v)) return null;
  try { const u = new URL(v); return u.protocol === 'https:' && u.hostname ? u.href : null; } catch { return null; }
}

/** `sessionsUrl` comes ONLY from the stored plan settings (never a request body) and is re-validated here. */
export interface AssignmentEmailOpts { eventName: string; sessionsUrl?: string | null; updated: boolean; /** Replaces the opening sentence (the late-placement email). */ intro?: string }

const TD = 'padding:6px 8px;border-bottom:1px solid #e3e8ed;vertical-align:top;';
const TH = 'padding:6px 8px;border-bottom:2px solid #1E2B38;text-align:left;color:#1E2B38;font-size:13px;';

export function renderAssignmentEmail(r: SaSnapshotRecipient, opts: AssignmentEmailOpts): { subject: string; html: string; text: string } {
  const subject = `${opts.updated ? 'Updated: ' : ''}Your ${opts.eventName} session assignments`;
  const intro = opts.intro ?? (opts.updated ? 'Your session assignments have changed since the last email we sent. This list replaces it.' : 'Here are your session assignments.');
  const outro1 = 'These sessions are final unless you hear otherwise from us.';
  const outro2 = 'If you have questions, reply to this email.';
  const when = (x: { day: string; stretch: string; start: string }) => `${x.day}, open stretch ${x.stretch || 'TBA'}, competition start ${x.start}`;

  const lines = sortedSnapshotLines(r.lines);
  const synchro = [...r.synchro].sort((a, b) => a.session - b.session);
  const lineRows = lines.map((l) => `<tr><td style="${TD}">${esc(l.discipline)} ${esc(l.levels)}</td><td style="${TD}">${l.session}</td><td style="${TD}">${esc(l.day)}</td><td style="${TD}">${esc(l.stretch || 'TBA')}</td><td style="${TD}">${esc(l.start)}</td><td style="${TD}">${esc(l.gym)}</td></tr>${l.athletes?.length ? `<tr><td colspan="6" style="${TD}font-size:12px;color:#4a5a66;">Athletes: ${l.athletes.map(esc).join(', ')}</td></tr>` : ''}`).join('');
  const table = lines.length
    ? `<table role="presentation" width="100%" style="border-collapse:collapse;font-size:13px;margin:12px 0;"><tr><th style="${TH}">Team</th><th style="${TH}">Session</th><th style="${TH}">Day</th><th style="${TH}">Open stretch</th><th style="${TH}">Start</th><th style="${TH}">Gym</th></tr>${lineRows}</table>`
    : '';
  const synchroRowsHtml = synchro.map((s) => `<tr><td style="${TD}">${esc(s.athlete)} with ${esc(s.partner)}</td><td style="${TD}">${s.session}</td><td style="${TD}">${esc(s.day)}</td><td style="${TD}">${esc(s.stretch || 'TBA')}</td><td style="${TD}">${esc(s.start)}</td></tr>`).join('');
  const synchroTable = synchro.length
    ? `<table role="presentation" width="100%" style="border-collapse:collapse;font-size:13px;margin:12px 0;"><tr><th style="${TH}">Synchro</th><th style="${TH}">Session</th><th style="${TH}">Day</th><th style="${TH}">Open stretch</th><th style="${TH}">Start</th></tr>${synchroRowsHtml}</table>`
    : '';
  const bodyHtml = `<p style="margin:0 0 12px;">Hello ${esc(r.name)},</p><p style="margin:0 0 12px;">${esc(intro)}</p>${table}${synchroTable}<p style="margin:12px 0 0;">${esc(outro1)} ${esc(outro2)}</p>`;
  const link = validSessionsUrl(opts.sessionsUrl);
  const html = renderEmail({ heading: esc(subject), bodyHtml, ...(link ? { cta: { text: 'View Sessions Live', href: esc(link) } } : {}) });

  const text = [
    `Hello ${r.name},`, '', intro, '',
    ...lines.flatMap((l) => [`${l.discipline} ${l.levels}: Session ${l.session}, ${when(l)}, ${l.gym} gym`, ...(l.athletes?.length ? [`  Athletes: ${l.athletes.join(', ')}`] : [])]),
    ...synchro.map((s) => `Synchro, ${s.athlete} with ${s.partner}: Session ${s.session}, ${when(s)}`),
    '', outro1, outro2,
    ...(link ? ['', `View Sessions Live: ${link}`] : []),
  ].join('\n');
  return { subject, html, text };
}


/** The email a club (or independent) gets when athletes who paid after Publish are placed with their teams: the same table and order as the
 *  Publish email, an "Updated:" subject, and an opening line naming each athlete and where they are. One email lists every athlete placed in the
 *  same run. `placedIn` = the team's snapshot line (or a plain text when the stored snapshot no longer has it). */
export function renderLatePlacementEmail(
  r: SaSnapshotRecipient, opts: { eventName: string; sessionsUrl?: string | null; placed: { athlete: string; placedIn: SaSnapshotLine | string }[] },
): { subject: string; html: string; text: string } {
  const whereOf = (p: SaSnapshotLine | string): string => (typeof p === 'string' ? p
    : `${p.discipline} ${p.levels}, Session ${p.session}, ${p.day}, competition start ${p.start}, ${p.gym} gym`);
  const [only] = opts.placed;
  const intro = opts.placed.length === 1
    ? `${only.athlete} registered after your sessions were sent. They are in: ${whereOf(only.placedIn)}.`
    : `${opts.placed.map((x) => x.athlete).join(', ')} registered after your sessions were sent. Where each one is: ${opts.placed.map((x) => `${x.athlete}: ${whereOf(x.placedIn)}`).join('; ')}.`;
  return renderAssignmentEmail(r, { eventName: opts.eventName, sessionsUrl: opts.sessionsUrl, updated: true, intro });
}
