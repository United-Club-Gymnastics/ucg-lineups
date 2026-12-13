// Copied from ucg-platform@e62f98a5 src/lib/session-assignments/scoreflippers.ts — keep in sync by hand
// ScoreFlippers adapter (spec §3.1): parsed sheet rows -> SaInput + warnings.
// Independent of exceljs so it is testable; `workbook.ts` has the thin exceljs reader.
import {
  ARRIVAL_IDS,
  type ArrivalId,
  type SaAnswers,
  type SaAthleteEntry,
  type SaClub,
  type SaDay,
  type SaDiscipline,
  type SaGrouping,
  type SaImportWarning,
  type SaInput,
  type SaSurvey,
  type SaSynchroPair,
  type SaTimeOfDay,
} from './types';

export type SheetRows = ReadonlyArray<ReadonlyArray<unknown> | Record<string, unknown>>;

export interface ScoreFlippersSheets {
  athletes: SheetRows; // Full athlete details: one row per athlete x apparatus
  survey?: SheetRows; // Club survey responses (long format)
  emails?: SheetRows; // Club emails
  independents?: SheetRows; // Independent session requests (2027 form)
  independentEmails?: SheetRows; // Name, Contact Email
  synchro?: SheetRows; // Partners
}

export interface ScoreFlippersOptions {
  levelMap?: Record<string, string>; // admin-confirmed overrides: ScoreFlippers code -> level id
  questionMap?: Record<string, SurveyField>; // admin-confirmed overrides: exact question text -> field
  loadedAt?: string;
  independentPrefix?: RegExp; // club names that mean "independent athlete"
}

export type SurveyField = 'arrival' | 'day' | 'time' | 'grouping' | 'notes';

export interface SaUnmappedItem {
  kind: 'level' | 'question';
  code: string;
  count: number;
}

export interface ScoreFlippersResult {
  input: SaInput;
  unmapped: SaUnmappedItem[];
}

export class SaImportError extends Error {
  file: string;
  missingColumns: string[];
  constructor(file: string, missingColumns: string[]) {
    super(`${file}: missing required column${missingColumns.length === 1 ? '' : 's'} ${missingColumns.map((c) => `"${c}"`).join(', ')}`);
    this.name = 'SaImportError';
    this.file = file;
    this.missingColumns = missingColumns;
  }
}

export const DEFAULT_LEVEL_CODES: Record<string, string> = {
  XS: 'Silver',
  XG: 'Gold',
  XP: 'Platinum',
  XD: 'Diamond',
  XSA: 'Sapphire',
  L9: 'Sapphire',
  OPEN: 'Infinity',
  INF: 'Infinity',
  DEV: 'Dev',
  INT: 'Int',
  ADV: 'Adv',
  NF: 'NF',
  IF: 'IF',
  HF: 'HF',
  // already-canonical names pass through
  SILVER: 'Silver',
  GOLD: 'Gold',
  PLATINUM: 'Platinum',
  DIAMOND: 'Diamond',
  SAPPHIRE: 'Sapphire',
  INFINITY: 'Infinity',
};

const EVENT_CODES: Record<string, string> = {
  VAULT: 'VT',
  BARS: 'UB',
  BEAM: 'BB',
  FLOOR: 'FX',
  'FLOOR MENS': 'FX',
  'POMMEL HORSE': 'PH',
  RINGS: 'SR',
  'VAULT MENS': 'VT',
  'PARALLEL BARS': 'PB',
  'HIGH BAR': 'HB',
  TUMBLING: 'TU',
  TRAMPOLINE: 'TR',
  'SYNCHRONIZED TRAMPOLINE': 'SY',
  'DOUBLE MINI TRAMPOLINE': 'DM',
};

const TNT_RANK: Record<string, number> = { NF: 0, IF: 1, HF: 2 };

// ---------- small helpers ----------

const str = (v: unknown): string => (v === null || v === undefined ? '' : String(v).trim());
const norm = (h: unknown): string => str(h).toLowerCase().replace(/[^a-z0-9]/g, '');

interface Sheet {
  headers: string[];
  rows: unknown[][];
}

function toSheet(rows: SheetRows): Sheet {
  if (!rows.length) return { headers: [], rows: [] };
  if (Array.isArray(rows[0])) {
    const [h, ...rest] = rows as unknown[][];
    return { headers: h.map(str), rows: rest };
  }
  const objs = rows as Record<string, unknown>[];
  const headers: string[] = [];
  objs.forEach((o) => Object.keys(o).forEach((k) => { if (!headers.includes(k)) headers.push(k); }));
  return { headers, rows: objs.map((o) => headers.map((h) => o[h])) };
}

// indexes of the columns whose normalised header is one of the aliases (in sheet order)
function colsOf(s: Sheet, ...aliases: string[]): number[] {
  const want = aliases.map(norm);
  return s.headers.reduce<number[]>((acc, h, i) => { if (want.includes(norm(h))) acc.push(i); return acc; }, []);
}

function requireCols(file: string, s: Sheet, spec: Record<string, string[]>): Record<string, number> {
  const out: Record<string, number> = {};
  const missing: string[] = [];
  Object.entries(spec).forEach(([name, aliases]) => {
    const found = colsOf(s, ...aliases)[0];
    if (found === undefined) missing.push(aliases[0]); else out[name] = found;
  });
  if (missing.length) throw new SaImportError(file, missing);
  return out;
}

function normDiscipline(v: unknown): SaDiscipline | null {
  const t = str(v).toUpperCase().replace(/\s/g, '');
  if (t === 'WAG') return 'WAG';
  if (t === 'MAG') return 'MAG';
  if (t === 'T&T' || t === 'TNT' || t === 'TT' || t === 'T&TRAMPOLINE') return 'TNT';
  return null;
}

function parseDay(v: unknown): SaDay | 'none' {
  const t = str(v).toLowerCase();
  if (t.startsWith('thu')) return 'thu';
  if (t.startsWith('fri')) return 'fri';
  return 'none';
}

function parseTime(v: unknown): SaTimeOfDay | 'none' {
  const t = str(v).toLowerCase();
  if (t.startsWith('morn')) return 'morning';
  if (t.startsWith('after')) return 'afternoon';
  if (t.startsWith('even')) return 'evening';
  return 'none';
}

function parseGrouping(v: unknown): SaGrouping {
  const t = str(v).toLowerCase();
  if (/separate|apart/.test(t)) return 'separate';
  if (/day/.test(t)) return 'day';
  return 'none';
}

// 2026 asked for the first session a team could make ("Thursday Session 1 (7:30a)"); keep that exact session.
const SESSION_TO_ARRIVAL: Record<number, ArrivalId> = {
  1: 'wednesday-before-8pm',
  2: 'wednesday-after-8pm',
  3: 'sometime-thursday',
  4: 'sometime-thursday',
  5: 'friday-before-5pm',
  6: 'friday-before-5pm',
};

export function parseArrival(v: unknown): { arrival: ArrivalId | null; earliestSession?: number } {
  const raw = str(v);
  if (!raw) return { arrival: null };
  const sess = /session\s*(\d)/i.exec(raw);
  if (sess) {
    const n = Number(sess[1]);
    return { arrival: SESSION_TO_ARRIVAL[n] ?? null, earliestSession: n };
  }
  const t = raw.toLowerCase();
  const exact = ARRIVAL_IDS.find((id) => norm(id) === norm(raw));
  if (exact) return { arrival: exact };
  if (/after\s*8/.test(t)) return { arrival: 'wednesday-after-8pm' };
  if (/before\s*8/.test(t)) return { arrival: 'wednesday-before-8pm' };
  if (/noon/.test(t)) return { arrival: 'wednesday-by-noon' };
  if (/tues/.test(t)) return { arrival: 'tuesday-or-earlier' };
  if (/fri/.test(t)) return { arrival: 'friday-before-5pm' };
  if (/thu/.test(t)) return { arrival: 'sometime-thursday' };
  return { arrival: null };
}

// ScoreFlippers' question text changed between 2025, 2026 and 2027: match by keyword (spec §3.1).
export function mapQuestion(q: string, override?: Record<string, SurveyField>): SurveyField | null {
  if (override && q in override) return override[q];
  const t = q.toLowerCase();
  if (/note|comment|anything else/.test(t)) return 'notes';
  if (/group|priorit|separate|apart/.test(t)) return 'grouping';
  if (/arriv|requirement|earliest|first session/.test(t)) return 'arrival';
  if (/\btime\b|morning|afternoon|evening/.test(t)) return 'time';
  if (/day|prefer/.test(t)) return 'day';
  return null;
}

const DEFAULT_ARRIVAL: ArrivalId = 'wednesday-before-8pm';

interface PartialAnswers { arrival?: ArrivalId | null; earliestSession?: number; day?: SaDay | 'none'; time?: SaTimeOfDay | 'none' }

function finish(p: PartialAnswers): SaAnswers {
  const a: SaAnswers = { arrival: p.arrival ?? DEFAULT_ARRIVAL, day: p.day ?? 'none', time: p.time ?? 'none' };
  if (p.earliestSession !== undefined) a.earliestSession = p.earliestSession;
  return a;
}

// ---------- main ----------

export function adaptScoreFlippers(sheets: ScoreFlippersSheets, opts: ScoreFlippersOptions = {}): ScoreFlippersResult {
  const warnings: SaImportWarning[] = [];
  const isIndependentClub = (club: string) => (opts.independentPrefix ?? /^independent/i).test(club);
  const levelCodes: Record<string, string> = { ...DEFAULT_LEVEL_CODES };
  Object.entries(opts.levelMap ?? {}).forEach(([k, v]) => { levelCodes[k.toUpperCase()] = v; });
  const unmappedLevels = new Map<string, number>();
  const unmappedQuestions = new Map<string, number>();
  const unknownEvents = new Set<string>();
  const levelOf = (code: unknown): string | null => {
    const c = str(code);
    if (!c) return null;
    const hit = levelCodes[c.toUpperCase()];
    if (hit) return hit;
    unmappedLevels.set(c, (unmappedLevels.get(c) ?? 0) + 1);
    return null;
  };

  // ----- athletes -----
  const a = toSheet(sheets.athletes);
  const ac = requireCols('Full athlete details', a, {
    name: ['Athlete', 'Name'], club: ['Club'], type: ['Type', 'Discipline'], event: ['Event', 'Apparatus'], status: ['Status'], level: ['Level'],
  });
  const athleteMap = new Map<string, SaAthleteEntry>();
  const apparatusSets = new Map<string, Set<string>>();
  a.rows.forEach((r) => {
    const name = str(r[ac.name]);
    if (!name) return;
    const club = str(r[ac.club]);
    const disc = normDiscipline(r[ac.type]);
    if (!disc) return;
    // Only the Status column counts; the Scratch tick box is ignored (spec §2).
    if (str(r[ac.status]).toLowerCase() !== 'included') return;
    const level = levelOf(r[ac.level]);
    if (!level) return;
    const ev = str(r[ac.event]);
    const app = EVENT_CODES[ev.toUpperCase()];
    if (!app) {
      if (!unknownEvents.has(ev)) {
        unknownEvents.add(ev);
        warnings.push({ kind: 'unknown-event', message: `Unknown apparatus name "${ev}": rows with it were left out.`, ref: ev });
      }
      return;
    }
    const personKey = `${name}|${club}`;
    const key = `${personKey}|${disc}`;
    let e = athleteMap.get(key);
    if (!e) {
      e = { personKey, name, clubKey: isIndependentClub(club) ? `ind:${name}` : club, discipline: disc, levelId: level, apparatus: [] };
      athleteMap.set(key, e);
      apparatusSets.set(key, new Set());
    } else if (disc === 'TNT' && (TNT_RANK[level] ?? -1) > (TNT_RANK[e.levelId] ?? -1)) {
      e.levelId = level; // T&T may carry per-event levels: the line level is the highest
    }
    const set = apparatusSets.get(key) as Set<string>;
    if (!set.has(app)) { set.add(app); e.apparatus.push(app); }
  });
  const athletes = [...athleteMap.values()];

  // ----- emails -----
  const emailByClub = new Map<string, string>();
  if (sheets.emails) {
    const s = toSheet(sheets.emails);
    // Either a two-column Club / Email sheet, or the ScoreFlippers League Communications export
    // (Name, Club, Contact, Role, ...), where only Role "Club Email" rows are club addresses.
    const c = requireCols('Club emails', s, { club: ['Club'], email: ['Email', 'Contact Email', 'Contact'] });
    const role = colsOf(s, 'Role')[0];
    s.rows.forEach((r) => {
      if (role !== undefined && str(r[role]) && norm(str(r[role])) !== norm('Club Email')) return;
      const k = str(r[c.club]);
      const e = str(r[c.email]).split(/[\s,;]+/).filter((x) => x.includes('@')).join(', ');
      if (k && e && !emailByClub.has(k)) emailByClub.set(k, e);
    });
  }
  const emailByInd = new Map<string, string>();
  if (sheets.independentEmails) {
    const s = toSheet(sheets.independentEmails);
    const c = requireCols('Independent emails', s, { name: ['Name', 'Athlete'], email: ['Contact Email', 'Email'] });
    s.rows.forEach((r) => { const k = str(r[c.name]); const e = str(r[c.email]); if (k && e && !emailByInd.has(k)) emailByInd.set(k, e); });
  }

  // ----- club survey -----
  const surveyAnswers = new Map<string, Map<string, PartialAnswers>>(); // clubKey -> key -> partial
  const clubGrouping = new Map<string, SaGrouping>();
  const clubNotes = new Map<string, string[]>();
  if (sheets.survey) {
    const s = toSheet(sheets.survey);
    const c = requireCols('Club survey responses', s, { club: ['Club'], target: ['Target', 'Level'], question: ['Survey', 'Question'], response: ['Response', 'Answer'] });
    const discCols = colsOf(s, 'Type', 'Discipline');
    if (!discCols.length) throw new SaImportError('Club survey responses', ['Type']);
    s.rows.forEach((r) => {
      const club = str(r[c.club]);
      if (!club || isIndependentClub(club)) return;
      const disc = discCols.map((i) => normDiscipline(r[i])).find((d) => d !== null) ?? null;
      if (!disc) return;
      const q = str(r[c.question]);
      const field = mapQuestion(q, opts.questionMap);
      if (!field) { unmappedQuestions.set(q, (unmappedQuestions.get(q) ?? 0) + 1); return; }
      const resp = str(r[c.response]);
      if (field === 'grouping') { if (!clubGrouping.has(club)) clubGrouping.set(club, parseGrouping(resp)); return; }
      if (field === 'notes') {
        if (resp) { const list = clubNotes.get(club) ?? []; if (!list.includes(resp)) list.push(resp); clubNotes.set(club, list); }
        return;
      }
      const target = str(r[c.target]);
      let key: string;
      if (disc === 'TNT') key = 'TNT';
      else if (!target || /^all/i.test(target)) key = disc;
      else { const lvl = levelOf(target); if (!lvl) return; key = `${disc}:${lvl}`; }
      const byKey = surveyAnswers.get(club) ?? new Map<string, PartialAnswers>();
      surveyAnswers.set(club, byKey);
      const p = byKey.get(key) ?? {};
      byKey.set(key, p);
      if (field === 'day') p.day = parseDay(resp);
      else if (field === 'time') p.time = parseTime(resp);
      else if (field === 'arrival') { const ar = parseArrival(resp); p.arrival = ar.arrival; if (ar.earliestSession !== undefined) p.earliestSession = ar.earliestSession; }
    });
  }

  // ----- independents (2027 form) -----
  const indRows = new Map<string, { byDisc: Map<string, SaAnswers>; notes: string[]; email: string }>();
  if (sheets.independents) {
    const s = toSheet(sheets.independents);
    const c = requireCols('Independent session requests', s, { name: ['Name', 'Athlete'], disc: ['Discipline', 'Type'] });
    const day = colsOf(s, 'Preferred Day', 'Day')[0];
    const time = colsOf(s, 'Preferred Time', 'Time')[0];
    const arr = colsOf(s, 'Arrival')[0];
    const notes = colsOf(s, 'Notes')[0];
    const email = colsOf(s, 'Email', 'Contact Email')[0];
    s.rows.forEach((r) => {
      const name = str(r[c.name]);
      if (!name) return;
      const dRaw = str(r[c.disc]);
      const disc = /^all/i.test(dRaw) || !dRaw ? 'All' : normDiscipline(dRaw);
      if (!disc) return;
      const ent = indRows.get(name) ?? { byDisc: new Map<string, SaAnswers>(), notes: [], email: '' };
      indRows.set(name, ent);
      const ar = arr !== undefined ? parseArrival(r[arr]) : { arrival: null };
      ent.byDisc.set(disc, finish({
        arrival: ar.arrival,
        day: day !== undefined ? parseDay(r[day]) : 'none',
        time: time !== undefined ? parseTime(r[time]) : 'none',
      }));
      const n = notes !== undefined ? str(r[notes]) : '';
      if (n && !ent.notes.includes(n)) ent.notes.push(n);
      if (email !== undefined && str(r[email])) ent.email = str(r[email]);
    });
  }

  // ----- clubs, surveys -----
  const clubs: SaClub[] = [];
  const surveys: SaSurvey[] = [];
  const clubNames = [...new Set(athletes.filter((x) => !x.clubKey.startsWith('ind:')).map((x) => x.clubKey))].sort((x, y) => x.localeCompare(y, 'en'));
  clubNames.forEach((name) => {
    const email = emailByClub.get(name) ?? null;
    clubs.push({ clubKey: name, name, email, independent: false, grouping: clubGrouping.get(name) ?? 'none', notes: (clubNotes.get(name) ?? []).join('\n') });
    if (!email) warnings.push({ kind: 'no-email', message: `${name} has no contact email, so it won't get the publish email.`, ref: name });
    surveyAnswers.get(name)?.forEach((p, key) => surveys.push({ clubKey: name, key, answers: finish(p) }));
  });
  const indNames = [...new Set(athletes.filter((x) => x.clubKey.startsWith('ind:')).map((x) => x.name))].sort((x, y) => x.localeCompare(y, 'en'));
  indNames.forEach((name) => {
    const clubKey = `ind:${name}`;
    const ent = indRows.get(name);
    const email = emailByInd.get(name) || ent?.email || null;
    clubs.push({ clubKey, name, email, independent: true, grouping: 'none', notes: ent?.notes.join('\n') ?? '' });
    if (!email) warnings.push({ kind: 'no-email', message: `${name} (independent) has no contact email.`, ref: name });
    if (!ent) { warnings.push({ kind: 'independent-no-answers', message: `${name} (independent) has no session request answers.`, ref: name }); return; }
    (['WAG', 'MAG', 'TNT'] as const).forEach((d) => {
      const ans = ent.byDisc.get(d) ?? ent.byDisc.get('All'); // a discipline row wins over "All"
      if (ans) surveys.push({ clubKey, key: d, answers: ans });
    });
  });

  // ----- no-survey and rotation-split warnings -----
  const answered = new Set(surveys.map((x) => `${x.clubKey}#${x.key}`));
  const noSurvey = new Set<string>();
  const splitCounts = new Map<string, Map<string, number>>(); // club|disc|level -> apparatus -> count
  athletes.forEach((x) => {
    if (x.clubKey.startsWith('ind:')) return;
    const specific = `${x.clubKey}#${x.discipline}:${x.levelId}`;
    const general = `${x.clubKey}#${x.discipline}`;
    if (!answered.has(specific) && !answered.has(general)) noSurvey.add(`${x.clubKey}|${x.discipline === 'TNT' ? 'T&T' : x.discipline}`);
    if (x.discipline === 'TNT') return;
    const k = `${x.clubKey}|${x.discipline}|${x.levelId}`;
    const m = splitCounts.get(k) ?? new Map<string, number>();
    splitCounts.set(k, m);
    x.apparatus.forEach((ap) => m.set(ap, (m.get(ap) ?? 0) + 1));
  });
  noSurvey.forEach((k) => {
    const [club, d] = k.split('|');
    warnings.push({ kind: 'no-survey', message: `${club} has no survey answers for ${d}; treated as available for every session, no preference.`, ref: k });
  });
  splitCounts.forEach((m, k) => {
    const [club, disc, level] = k.split('|');
    const limit = disc === 'MAG' ? 14 : 12;
    const over = [...m.entries()].filter(([, n]) => n > limit);
    if (over.length) warnings.push({ kind: 'rotation-split', message: `${club} ${disc} ${level} has more than ${limit} on ${over.map(([ap, n]) => `${ap} (${n})`).join(', ')}: it will need a rotation split.`, ref: k });
  });

  // ----- synchro -----
  const pairs: SaSynchroPair[] = [];
  if (sheets.synchro) {
    const s = toSheet(sheets.synchro);
    const c = requireCols('Synchro partners', s, { c1: ['Club 1'], a1: ['Athlete 1'], c2: ['Club 2'], a2: ['Athlete 2'] });
    const tnt = new Set(athletes.filter((x) => x.discipline === 'TNT').map((x) => x.personKey));
    s.rows.forEach((r) => {
      const n1 = str(r[c.a1]); const n2 = str(r[c.a2]);
      if (!n1 && !n2) return;
      const k1 = `${n1}|${str(r[c.c1])}`; const k2 = `${n2}|${str(r[c.c2])}`;
      if (tnt.has(k1) && tnt.has(k2)) pairs.push({ a: k1, b: k2 });
      else warnings.push({ kind: 'synchro-unmatched', message: `Synchro partners ${n1} (${str(r[c.c1])}) and ${n2} (${str(r[c.c2])}) were not both found among the T&T athletes.`, ref: `${k1}+${k2}` });
    });
  }

  // ----- unmapped -----
  const unmapped: SaUnmappedItem[] = [
    ...[...unmappedLevels.entries()].map(([code, count]) => ({ kind: 'level' as const, code, count })),
    ...[...unmappedQuestions.entries()].map(([code, count]) => ({ kind: 'question' as const, code, count })),
  ];
  unmapped.forEach((u) => warnings.push({
    kind: u.kind === 'level' ? 'unmapped-level' : 'unmapped-question',
    message: u.kind === 'level' ? `Level code "${u.code}" (${u.count} rows) isn't mapped to a level; those rows were left out until you map it.` : `Survey question "${u.code}" isn't recognised; its answers were left out until you map it.`,
    ref: u.code,
  }));

  return {
    input: { source: 'scoreflippers', loadedAt: opts.loadedAt ?? new Date().toISOString(), athletes, clubs, surveys, pairs, warnings },
    unmapped,
  };
}
