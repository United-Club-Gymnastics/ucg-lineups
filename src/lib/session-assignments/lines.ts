// Copied from ucg-platform@e62f98a5 supabase/functions/_shared/session-assignments/lines.ts — keep in sync by hand
// Shared with the publish-session-assignments edge function (Deno): keep this file pure (no DOM, no Node, no Deno, no import.meta).
// Builds the engine model from the normalised input + settings (spec §4 "lines.ts"):
// one line per club x gym (WAG levels sharing a gym merge when their answers match), one line per independent
// athlete per discipline, plus the precomputed indexes the engine needs.
import type { SaAnswers, SaAthleteEntry, SaClub, SaDay, SaGym, SaInput, SaLine, SaModel, SaSettings, SaTimeOfDay } from './types';

export function sessionTimeOfDay(start: string, bands: { afternoonFrom: string; eveningFrom: string }): SaTimeOfDay {
  if (start < bands.afternoonFrom) return 'morning';
  if (start < bands.eveningFrom) return 'afternoon';
  return 'evening';
}

export function gymForLevel(settings: SaSettings, discipline: SaAthleteEntry['discipline'], levelId: string): SaGym | undefined {
  return settings.gyms.find((g) => g.discipline === discipline && g.levelIds.includes(levelId));
}

export function groupOfLevel(gym: SaGym, levelId: string): string | null {
  return gym.groups?.find((g) => g.levelIds.includes(levelId))?.id ?? null;
}

// NAIGC (UCG from 2027) Alumni is one club in name only: its teams may share a session with each other, so the
// same-club rules (keep together / keep apart) don't apply. The shared-athlete rule still does (Julia 2026-11-02).
const NO_CLUB_PAIRS = /^(naigc|ucg) alumni$/i;
export const skipsClubPairs = (club: string): boolean => NO_CLUB_PAIRS.test(club.trim());

export function detectVolunteer(notes: string): boolean {
  return /volunteer/i.test(notes);
}

const answersSig = (a: SaAnswers | null): string => (a ? JSON.stringify([a.arrival, a.day, a.time, a.earliestSession ?? null]) : 'none');

interface Draft {
  club: SaClub;
  gym: SaGym;
  groupId: string | null;
  levelIds: string[];
  athletes: SaAthleteEntry[];
  answers: SaAnswers | null;
  merged: boolean;
  discipline: SaAthleteEntry['discipline'];
  /** Set on the parts of a split T&T line: the unsplit line's level set (its id stays the same for part 1) and where this part sits. */
  part?: { n: number; of: number; baseLevelIds: string[]; key: string };
}

/** Key of a club x gym T&T line in `SaSettings.lineSplits`. A non-independent club has exactly one T&T line per gym, so this survives re-uploads. */
export const lineSplitKey = (clubKey: string, gymId: string): string => `${clubKey}|${gymId}`;

/** The label of a split part without its " · part k of N" tail (the table shows that as a chip). */
export const splitBaseLabel = (label: string): string => label.replace(/ · part \d+ of \d+$/, '');

/** Splits each non-independent T&T draft by `settings.lineSplits` (parts 2..N; everyone else is part 1). Unknown personKeys are ignored, an
 *  athlete listed twice stays in the first part that lists them, empty parts are dropped, and a split that would leave part 1 empty is ignored. */
function applySplits(drafts: Draft[], settings: SaSettings): Draft[] {
  const splits = settings.lineSplits;
  if (!splits) return drafts;
  const tntCount = new Map<string, number>();
  drafts.forEach((d) => { if (d.discipline === 'TNT' && !d.club.independent) { const k = lineSplitKey(d.club.clubKey, d.gym.id); tntCount.set(k, (tntCount.get(k) ?? 0) + 1); } });
  const out: Draft[] = [];
  drafts.forEach((d) => {
    const key = lineSplitKey(d.club.clubKey, d.gym.id);
    const spec = d.discipline === 'TNT' && !d.club.independent && tntCount.get(key) === 1 && Array.isArray(splits[key]) ? splits[key] : null;
    if (!spec) { out.push(d); return; }
    const mine = new Set(d.athletes.map((a) => a.personKey));
    const taken = new Set<string>();
    const extra = spec.map((keys) => (Array.isArray(keys) ? keys : []).filter((k) => {
      if (typeof k !== 'string' || !mine.has(k) || taken.has(k)) return false;
      taken.add(k);
      return true;
    })).filter((keys) => keys.length > 0);
    const first = d.athletes.filter((a) => !taken.has(a.personKey));
    if (extra.length === 0 || first.length === 0) { out.push(d); return; }
    const groups = [first, ...extra.map((keys) => { const set = new Set(keys); return d.athletes.filter((a) => set.has(a.personKey)); })];
    groups.forEach((athletes, i) => {
      out.push({ ...d, athletes, levelIds: [...new Set(athletes.map((a) => a.levelId))], part: { n: i + 1, of: groups.length, baseLevelIds: d.levelIds, key } });
    });
  });
  return out;
}

export function buildModel(input: SaInput, settings: SaSettings): SaModel {
  const warnings: string[] = [];
  const sessions = [...settings.sessions].sort((x, y) => x.number - y.number);
  sessions.forEach((s, i) => {
    if (s.number !== i + 1) throw new Error('Sessions must be numbered 1..N with no gaps.');
  });
  const sessionCount = sessions.length;
  const sessionDay: SaDay[] = [sessions[0].day, ...sessions.map((s) => s.day)];
  const sessionTod: SaTimeOfDay[] = [sessionTimeOfDay(sessions[0].start, settings.timeBands), ...sessions.map((s) => sessionTimeOfDay(s.start, settings.timeBands))];

  const surveyBy = new Map<string, Map<string, SaAnswers>>();
  input.surveys.forEach((s) => {
    const m = surveyBy.get(s.clubKey) ?? new Map<string, SaAnswers>();
    surveyBy.set(s.clubKey, m);
    m.set(s.key, s.answers);
  });
  const athletesByClub = new Map<string, SaAthleteEntry[]>();
  input.athletes.forEach((a) => {
    const list = athletesByClub.get(a.clubKey) ?? [];
    athletesByClub.set(a.clubKey, list);
    list.push(a);
  });
  const surveyKeyFor = (clubKey: string, a: SaAthleteEntry): string => {
    const m = surveyBy.get(clubKey);
    if (a.discipline === 'TNT') return 'TNT';
    const specific = `${a.discipline}:${a.levelId}`;
    return m?.has(specific) ? specific : a.discipline;
  };

  const drafts: Draft[] = [];
  const noGym = new Set<string>();
  input.clubs.forEach((club) => {
    const mine = athletesByClub.get(club.clubKey) ?? [];
    if (club.independent) {
      // every independent athlete is their own line in each discipline
      mine.forEach((a) => {
        const gym = gymForLevel(settings, a.discipline, a.levelId);
        if (!gym) { noGym.add(`${a.discipline} ${a.levelId}`); return; }
        drafts.push({ club, gym, groupId: groupOfLevel(gym, a.levelId), levelIds: [a.levelId], athletes: [a], answers: surveyBy.get(club.clubKey)?.get(a.discipline) ?? null, merged: false, discipline: a.discipline });
      });
      return;
    }
    // group by gym (+ level group); merge levels whose answers match, like the 2026 Merge Clubs script
    const buckets = new Map<string, { gym: SaGym; groupId: string | null; byKey: Map<string, SaAthleteEntry[]> }>();
    mine.forEach((a) => {
      const gym = gymForLevel(settings, a.discipline, a.levelId);
      if (!gym) { noGym.add(`${a.discipline} ${a.levelId}`); return; }
      const groupId = groupOfLevel(gym, a.levelId);
      const bk = `${gym.id}|${groupId ?? ''}`;
      let b = buckets.get(bk);
      if (!b) { b = { gym, groupId, byKey: new Map() }; buckets.set(bk, b); }
      const sk = surveyKeyFor(club.clubKey, a);
      const list = b.byKey.get(sk) ?? [];
      b.byKey.set(sk, list);
      list.push(a);
    });
    buckets.forEach(({ gym, groupId, byKey }) => {
      const groups: { sig: string; answers: SaAnswers | null; athletes: SaAthleteEntry[]; keys: number }[] = [];
      byKey.forEach((as, sk) => {
        const answers = surveyBy.get(club.clubKey)?.get(sk) ?? null;
        const sig = answersSig(answers);
        const into = groups.find((x) => x.sig === sig || x.sig === 'none' || sig === 'none');
        if (into) {
          into.keys += 1;
          into.athletes.push(...as);
          if (into.sig === 'none') { into.sig = sig; into.answers = answers; }
        } else groups.push({ sig, answers, athletes: [...as], keys: 1 });
      });
      groups.forEach((g) => {
        drafts.push({ club, gym, groupId, levelIds: [...new Set(g.athletes.map((a) => a.levelId))], athletes: g.athletes, answers: g.answers, merged: g.keys > 1, discipline: gym.discipline });
      });
    });
  });
  noGym.forEach((x) => warnings.push(`No gym is set up for ${x}: those athletes are not in any line.`));

  const gymOrder = new Map(settings.gyms.map((g, i) => [g.id, i]));
  drafts.splice(0, drafts.length, ...applySplits(drafts, settings));
  drafts.sort((a, b) =>
    Number(a.club.independent) - Number(b.club.independent) ||
    displayName(a.club).localeCompare(displayName(b.club), 'en') ||
    (gymOrder.get(a.gym.id) ?? 0) - (gymOrder.get(b.gym.id) ?? 0));

  const names = settings.levelNames ?? {};
  const lvName = (id: string) => names[id] ?? id;
  const seenIds = new Map<string, number>();
  let partOneId = '';
  const lines: SaLine[] = drafts.map((d, index) => {
    const label = d.discipline === 'WAG' ? d.levelIds.map(lvName).join(', ')
      : d.discipline === 'MAG' ? (d.club.independent ? `MAG ${lvName(d.levelIds[0])}` : `MAG (${d.levelIds.map(lvName).join(', ')})`)
        : d.club.independent ? `T&T ${lvName(d.levelIds[0])}` : 'All T&T';
    // a split part's id comes from the UNSPLIT line's level set: part 1 keeps the id (and saved assignment) the line had before the split
    const baseId = `${d.club.clubKey}|${d.gym.id}|${[...(d.part?.baseLevelIds ?? d.levelIds)].sort().join('+')}${d.club.independent ? `|${d.discipline}` : ''}`;
    let lineId: string;
    if (d.part && d.part.n > 1) lineId = `${partOneId}~${d.part.n}`;
    else {
      const dup = seenIds.get(baseId) ?? 0;
      seenIds.set(baseId, dup + 1);
      lineId = dup ? `${baseId}#${dup + 1}` : baseId;
      partOneId = lineId;
    }
    const countVec = d.gym.apparatus.map((ap) => d.athletes.filter((a) => a.apparatus.includes(ap)).length);
    return {
      id: lineId,
      index,
      clubKey: d.club.clubKey,
      club: displayName(d.club),
      email: d.club.email,
      independent: d.club.independent,
      ...(d.club.account ? { account: true as const } : {}),
      gymId: d.gym.id,
      gymIndex: gymOrder.get(d.gym.id) ?? 0,
      groupId: d.groupId,
      discipline: d.discipline,
      label: d.part ? `${label} · part ${d.part.n} of ${d.part.of}` : label,
      ...(d.part ? { split: { key: d.part.key, part: d.part.n, parts: d.part.of, baseId: partOneId } } : {}),
      levelIds: d.levelIds,
      athletes: d.athletes,
      answers: d.answers,
      grouping: d.club.independent ? 'none' : d.club.grouping,
      notes: d.club.notes,
      merged: d.merged,
      counts: Object.fromEntries(d.gym.apparatus.map((ap, i) => [ap, countVec[i]])),
      countVec,
      personKeys: [...new Set(d.athletes.map((a) => a.personKey))],
      conflicts: [],
      clubLines: [],
    };
  });

  // who shares athletes with whom, and each club's lines
  const personLines = new Map<string, number[]>();
  lines.forEach((l) => l.personKeys.forEach((p) => { const list = personLines.get(p) ?? []; personLines.set(p, list); list.push(l.index); }));
  const byClub = new Map<string, number[]>();
  lines.forEach((l) => { const list = byClub.get(l.clubKey) ?? []; byClub.set(l.clubKey, list); list.push(l.index); });
  // the parts of one split T&T line never share a session (the hard "shares athletes" rule), and are NOT each other's club lines
  const siblingsOf = (l: SaLine): number[] => (l.split ? (byClub.get(l.clubKey) ?? []).filter((m) => m !== l.index && lines[m].split?.key === l.split?.key) : []);
  lines.forEach((l) => {
    const conf = new Set<number>();
    l.personKeys.forEach((p) => personLines.get(p)?.forEach((m) => { if (m !== l.index) conf.add(m); }));
    siblingsOf(l).forEach((m) => conf.add(m));
    l.conflicts = [...conf];
    const sib = new Set(siblingsOf(l));
    l.clubLines = skipsClubPairs(l.clubKey) ? [] : (byClub.get(l.clubKey) ?? []).filter((m) => m !== l.index && !sib.has(m));
  });

  const earliest = lines.map((l) => (l.answers ? l.answers.earliestSession ?? (l.answers.arrival ? settings.arrivalTable[l.answers.arrival] : 1) ?? 1 : 1));

  // reserved capacity and caps
  const gymIdx = new Map(settings.gyms.map((g, i) => [g.id, i]));
  const reservedLoad = settings.gyms.map((g) => Array.from({ length: sessionCount + 1 }, () => g.apparatus.map(() => 0)));
  settings.reserved.forEach((r) => {
    const gi = gymIdx.get(r.gym);
    if (gi === undefined || r.session < 1 || r.session > sessionCount) { warnings.push(`Reserved capacity "${r.label}" points at a gym or session that doesn't exist.`); return; }
    settings.gyms[gi].apparatus.forEach((ap, ai) => {
      reservedLoad[gi][r.session][ai] += typeof r.perApparatus === 'number' ? r.perApparatus : r.perApparatus[ap] ?? 0;
    });
  });
  const capByGroup = settings.gyms.map((g) => {
    const base = g.cap ?? settings.fallbackCaps[g.colour] ?? Infinity;
    const m: Record<string, number> = { '': base };
    g.groups?.forEach((gr) => { m[gr.id] = gr.cap ?? base; });
    return m;
  });

  // synchro pairs -> the T&T line of each partner
  const tntLine = (pk: string) => (personLines.get(pk) ?? []).find((i) => lines[i].discipline === 'TNT') ?? -1;
  const pairs = input.pairs.map((p) => ({ a: p.a, b: p.b, lineA: tntLine(p.a), lineB: tntLine(p.b) }));

  return {
    settings,
    lines,
    lineIndex: new Map(lines.map((l) => [l.id, l.index])),
    sessionCount,
    sessionDay,
    sessionTod,
    earliest,
    reservedLoad,
    capByGroup,
    pairs,
    personLines,
    warnings,
    ...(input.platform ? { host: input.platform.host } : {}),
  };
}

function displayName(c: SaClub): string {
  return c.independent ? `${c.name} (Independent)` : c.name;
}
