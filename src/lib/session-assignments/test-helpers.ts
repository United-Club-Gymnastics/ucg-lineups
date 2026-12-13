// Copied from ucg-platform@e62f98a5 src/lib/session-assignments/test-helpers.ts — keep in sync by hand
// Small hand-built scenes for the unit tests.
import { defaultSettings } from './defaults';
import type { ArrivalId, SaAnswers, SaAthleteEntry, SaClub, SaDiscipline, SaGrouping, SaInput, SaSettings, SaSurvey } from './types';

export const ans = (o: Partial<SaAnswers> & { arrival?: ArrivalId } = {}): SaAnswers => ({ arrival: 'wednesday-before-8pm', day: 'none', time: 'none', ...o });

export interface SceneClub { key: string; grouping?: SaGrouping; notes?: string; independent?: boolean }
export interface SceneAthlete { person: string; club: string; disc: SaDiscipline; level: string; apparatus: string[] }

export function scene(clubs: SceneClub[], athletes: SceneAthlete[], surveys: [string, string, SaAnswers][] = [], pairs: [string, string][] = []): SaInput {
  return {
    source: 'scoreflippers',
    loadedAt: '2027-01-01T00:00:00.000Z',
    clubs: clubs.map((c): SaClub => ({ clubKey: c.key, name: c.key, email: `${c.key}@example.test`, independent: !!c.independent, grouping: c.grouping ?? 'none', notes: c.notes ?? '' })),
    athletes: athletes.map((a): SaAthleteEntry => ({ personKey: `${a.person}|${a.club}`, name: a.person, clubKey: a.club, discipline: a.disc, levelId: a.level, apparatus: a.apparatus })),
    surveys: surveys.map(([clubKey, key, answers]): SaSurvey => ({ clubKey, key, answers })),
    pairs: pairs.map(([a, b]) => ({ a, b })),
    warnings: [],
  };
}

// n athletes of a club at a level, all four WAG apparatus
export function wagTeam(club: string, level: string, n: number, prefix = club): SceneAthlete[] {
  return Array.from({ length: n }, (_, i) => ({ person: `${prefix}-${level}-${i}`, club, disc: 'WAG' as const, level, apparatus: ['VT', 'UB', 'BB', 'FX'] }));
}

// the default layout but with the given gym caps and no reserved capacity
export function settings(over: Partial<SaSettings> = {}): SaSettings {
  const s = defaultSettings();
  s.reserved = [];
  return { ...s, ...over };
}
