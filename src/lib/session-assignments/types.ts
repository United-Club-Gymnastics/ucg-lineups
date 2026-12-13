// Copied from ucg-platform@e62f98a5 supabase/functions/_shared/session-assignments/types.ts — keep in sync by hand
// Shared with the publish-session-assignments edge function (Deno): keep this file pure (no DOM, no Node, no Deno, no import.meta).
// Nationals session assignments: shared types. Pure TypeScript, no React, no Supabase.
// Spec: docs/specs/2026-11-01-nationals-session-assignments.md (§3 input, §4 engine, §9 Julia's answers).

export type SaDiscipline = 'WAG' | 'MAG' | 'TNT';
export type SaDay = 'thu' | 'fri';
export type SaTimeOfDay = 'morning' | 'afternoon' | 'evening';
export type SaGrouping = 'none' | 'day' | 'separate';

export const ARRIVAL_IDS = [
  'tuesday-or-earlier',
  'wednesday-by-noon',
  'wednesday-before-8pm',
  'wednesday-after-8pm',
  'sometime-thursday',
  'friday-before-5pm',
] as const;
export type ArrivalId = (typeof ARRIVAL_IDS)[number];

export const ARRIVAL_LABELS: Record<ArrivalId, string> = {
  'tuesday-or-earlier': 'Tuesday or earlier',
  'wednesday-by-noon': 'Wednesday by noon',
  'wednesday-before-8pm': 'Wednesday before 8pm',
  'wednesday-after-8pm': 'Wednesday after 8pm',
  'sometime-thursday': 'Sometime on Thursday',
  'friday-before-5pm': 'Friday before 5pm',
};

// Survey answer choices (Julia 2026-11-01; nationals-registration-flow spec §3.2). 'none' = "No preference".
export const SURVEY_DAY_IDS = ['none', 'thu', 'fri'] as const satisfies readonly ('none' | SaDay)[];
export const SURVEY_DAY_LABELS: Record<'none' | SaDay, string> = { none: 'No preference', thu: 'Thursday', fri: 'Friday' };
export const SURVEY_TIME_IDS = ['none', 'morning', 'afternoon', 'evening'] as const satisfies readonly ('none' | SaTimeOfDay)[];
export const SURVEY_TIME_LABELS: Record<'none' | SaTimeOfDay, string> = {
  none: 'No preference', morning: 'Morning', afternoon: 'Afternoon', evening: 'Evening',
};
export const SURVEY_GROUPING_IDS = ['none', 'day', 'separate'] as const satisfies readonly SaGrouping[];
export const SURVEY_GROUPING_LABELS: Record<SaGrouping, string> = {
  none: 'No preference',
  day: 'Meeting our Preferred Day is MORE Important',
  separate: 'Keeping our Teams in Separate Sessions is MORE Important',
};

// ---------- Normalised input (spec §3) ----------

export interface SaAthleteEntry {
  personKey: string; // identifies a person across disciplines (the "two places at once" rule)
  name: string;
  clubKey: string;
  discipline: SaDiscipline;
  levelId: string;
  apparatus: string[]; // Included apparatus only
  /** Platform source only: the registration this entry came from (one live row per event / athlete / discipline, Z-02). `personKey` = athlete id. */
  regId?: string;
}

export interface SaClub {
  clubKey: string;
  name: string;
  email: string | null;
  independent: boolean;
  grouping: SaGrouping;
  notes: string;
  /** Platform source: this club / independent is an account (its emails are account addresses, not ScoreFlippers contacts). */
  account?: boolean;
}

export interface SaAnswers {
  arrival: ArrivalId | null;
  day: SaDay | 'none' | null;
  time: SaTimeOfDay | 'none' | null;
  earliestSession?: number; // only the 2026 comparison data carries this (the 2026 "first session" answer)
}

// key: 'WAG:<levelId>' | 'MAG' | 'TNT' | 'MAG:<levelId>' (legacy) | 'WAG' / 'MAG' / 'TNT' (independents, per discipline)
export interface SaSurvey {
  clubKey: string;
  key: string;
  answers: SaAnswers;
}

export interface SaSynchroPair {
  a: string; // personKeys
  b: string;
}

export type SaWarningKind =
  | 'no-survey'
  | 'no-email'
  | 'synchro-unmatched'
  | 'rotation-split'
  | 'independent-no-answers'
  | 'unmapped-level'
  | 'unmapped-question'
  | 'unknown-event'
  | 'no-gym'
  | 'host-moved';

export interface SaImportWarning {
  kind: SaWarningKind;
  message: string;
  ref?: string;
}

export interface SaInput {
  source: 'scoreflippers' | 'platform';
  loadedAt: string;
  athletes: SaAthleteEntry[];
  clubs: SaClub[];
  surveys: SaSurvey[];
  pairs: SaSynchroPair[];
  warnings: SaImportWarning[];
  /** Platform source only: what the read saw on the registrations (Phase 4, docs/plans/2026-11-04-session-assignments-phase4.md §1.1). */
  platform?: SaPlatformInput;
}

// ---------- Platform source (Phase 4) ----------

export interface SaPlatformInput {
  readAt: string;
  eventId: string;
  /** Every live paid registration's current session (`s`) and synchro-session override (`sy`), as event_sessions ids. */
  current: Record<string, { s: string | null; sy: string | null }>;
  host: SaHostState;
  /** The platform levels the athletes are in (names for display; the engine level comes from the level map). */
  levels: { id: string; name: string; discipline: SaDiscipline }[];
  /** Club manager account emails per club key. Display only. */
  managers: Record<string, string[]>;
}

/** What a host did by hand on the registrations since the last Publish (§1.3). */
export interface SaHostState {
  /** Lines the host placed by hand, all in one session: line id -> engine session number. */
  manual: Record<string, number>;
  /** Synchro pairs the host placed by hand: pair key (`pairKey`) -> session number. */
  synchro: Record<string, number>;
  /** Lines only some of whose athletes the host moved (or moved apart): line id -> one entry per session the moved athletes sit in. `session` 0 = a session the plan's layout doesn't know. */
  splits: Record<string, { session: number; regIds: string[]; names: string[] }[]>;
  /** Registrations with no session that Publish will place with their team (the host cleared them, or their team is placed). */
  unplacedByHost: string[];
  /** Synchro pairs whose two partners the host put in different places: pair key -> the warning text. */
  synchroSplits: Record<string, string>;
  /** Split lines whose athletes Publish placed and the host did not move: line id -> the session they agree on. */
  keep: Record<string, number>;
  /** The session the last Publish put each of its lines in (line id -> session number). Lets a line the host placed and then moved back drop its
   *  host flag AND go back to its published session instead of keeping the host's detour. */
  ledgerSession: Record<string, number>;
}

/** What the last Publish wrote to the registrations (`published_snapshot.platform`); only the placement RPC writes it. */
export interface SaPlatformLedger {
  version: 1;
  writtenAt: string;
  publishedAt: string;
  lines: Record<string, { session: number; comboId: string; gymId: string; groupId: string | null; clubKey: string; discipline: SaDiscipline; levelIds: string[] }>;
  regs: Record<string, { s: string; sy: string | null; prev: [string | null, string | null]; line: string; host?: true; late?: string }>;
  combos: Record<string, { levelIds: string[]; maxRoutines: Record<string, number> }>;
}

// ---------- Layout and settings ----------

export interface SaSessionDef {
  number: number; // must be 1..N contiguous
  day: SaDay;
  start: string; // 'HH:MM' 24h: competition start
  stretch?: string; // 'HH:MM' 24h: open stretch
  gymTimes?: Record<string, { start?: string; stretch?: string }>; // engine gym id -> times when that gym differs from the session's
  /** Platform source: engine gym id -> the event_sessions row (the session x gym combo) of this session. Filled from the event's layout. */
  combos?: Record<string, string>;
}

export interface SaLevelGroup {
  id: string;
  name: string;
  levelIds: string[];
  cap: number | null; // overrides the gym cap in sessions where this group runs
}

export interface SaGym {
  id: string;
  name: string;
  colour: string; // 'orange' | 'green' | ... used for the fallback cap
  discipline: SaDiscipline;
  levelIds: string[];
  apparatus: string[];
  cap: number | null; // routines per apparatus per session; null = fall back by colour
  groups?: SaLevelGroup[]; // levels that take turns in the gym (Yellow: Silver | Sapphire + Infinity)
  groupLocks?: Record<number, string>; // session number -> group id that always runs there
}

export interface SaReserved {
  label: string;
  gym: string; // gym id
  session: number;
  perApparatus: number | Record<string, number>;
}

export interface SaTimeBands {
  afternoonFrom: string; // 'HH:MM'
  eveningFrom: string;
}

export interface SaWeights {
  dayPoints: number;
  timePoints: number;
  sameGymBonus: number; // greedy: per same-club line in the same gym and session
  sameGymPlanValue: number; // plan value: per ordered pair (half of the greedy bonus, as in the prototype)
  separatePenalty: number; // club chose "keep teams apart"
  dayPenalty: number; // club chose "day first"
  nonePenalty: number; // no grouping preference
  loadFactor: number; // greedy: per routine on the session's fullest apparatus
  volunteerSpread: number; // per other volunteer line in the same session (any gym)
  unplaced: number; // plan value of a line with no session (negative)
}

export interface SaSettings {
  sessions: SaSessionDef[];
  gyms: SaGym[];
  arrivalTable: Record<ArrivalId, number>;
  reserved: SaReserved[];
  fallbackCaps: Record<string, number>; // by gym colour
  timeBands: SaTimeBands;
  weights: SaWeights;
  levelNames?: Record<string, string>; // display names; default is the level id
  /** Optional https link for the assignment email's "View Sessions Live" button (Publish card). Not part of what a club is told, so changing it never re-emails. */
  sessionsUrl?: string;
  /** Split a non-independent club's T&T line by athlete: key `<clubKey>|<gymId>` -> parts 2..N as lists of personKeys (everyone else is part 1). Admin-only; see `applySplits` in lines.ts. */
  lineSplits?: Record<string, string[][]>;
}

// ---------- Derived model (lines + indexes; immutable once built) ----------

export interface SaLine {
  id: string; // stable identity: club + gym + level set
  index: number;
  clubKey: string;
  club: string; // display name ("Name (Independent)" for independents)
  email: string | null;
  independent: boolean;
  /** Platform source: the club's / independent's emails are account addresses (see `SaClub.account`). */
  account?: boolean;
  gymId: string;
  gymIndex: number;
  groupId: string | null;
  discipline: SaDiscipline;
  label: string;
  levelIds: string[];
  athletes: SaAthleteEntry[];
  answers: SaAnswers | null;
  grouping: SaGrouping;
  notes: string;
  merged: boolean;
  counts: Record<string, number>; // per apparatus of the gym
  countVec: number[]; // same, in the gym's apparatus order
  personKeys: string[];
  conflicts: number[]; // indexes of lines sharing at least one athlete
  clubLines: number[]; // indexes of the same club's other lines
  /** Only on the parts of a split T&T line (`SaSettings.lineSplits`): `key` = `<clubKey>|<gymId>`, `baseId` = part 1's id (part k is `<baseId>~k`). */
  split?: { key: string; part: number; parts: number; baseId: string };
}

export interface SaModel {
  settings: SaSettings;
  lines: SaLine[];
  lineIndex: Map<string, number>;
  sessionCount: number;
  sessionDay: SaDay[]; // indexed by session number (0 unused)
  sessionTod: SaTimeOfDay[];
  earliest: number[]; // per line
  reservedLoad: number[][][]; // [gymIndex][session][apparatus index]
  capByGroup: Record<string, number>[]; // [gymIndex]: groupId or '' -> cap
  pairs: { a: string; b: string; lineA: number; lineB: number }[]; // lineX = the T&T line (-1 when missing)
  personLines: Map<string, number[]>;
  warnings: string[];
  host?: SaHostState; // platform source: copied from `input.platform.host`
}

// ---------- Plan (what the admin and the engine edit) ----------

export interface SaLineAssignment {
  session: number | null;
  manual: boolean;
  available?: number[]; // hand-edited "can make" sessions
  volunteer: boolean;
  /** With `manual`: the host placed this line on the platform, and Publish never overwrites it. */
  host?: true;
}

export interface SaPlan {
  assignments: Record<string, SaLineAssignment>;
  groupTypes: Record<string, Record<number, string>>; // gym id -> session -> group id (grouped gyms only)
}

export type SaStatusKind = 'met' | 'day' | 'missed' | 'bad' | 'none';

export interface SaProblem {
  kind: 'unavailable' | 'arrival' | 'group' | 'cap' | 'shared';
  text: string;
}

export interface SaStatus {
  kind: SaStatusKind;
  label: string;
  problems?: string[]; // hard-rule reasons (bad / none)
  notes?: string[]; // why the requested sessions weren't used (day / missed)
  warnings?: string[]; // allowed, but worth a look before publishing (a hand-placed level-group mix)
}

export interface SaSynchroResult {
  a: string;
  b: string;
  sessionA: number | null; // each partner's T&T session
  sessionB: number | null;
  session: number | null; // where they do SY; null = no session where both are free
  own: boolean; // true when SY happens in both partners' own T&T session
}
