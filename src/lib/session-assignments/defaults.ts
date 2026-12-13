// Copied from ucg-platform@e62f98a5 supabase/functions/_shared/session-assignments/defaults.ts — keep in sync by hand
// Shared with the publish-session-assignments edge function (Deno): keep this file pure (no DOM, no Node, no Deno, no import.meta).
import type { ArrivalId, SaGym, SaReserved, SaSessionDef, SaSettings, SaWeights } from './types';

export const DEFAULT_WEIGHTS: SaWeights = {
  dayPoints: 100,
  timePoints: 40,
  sameGymBonus: 30,
  sameGymPlanValue: 15,
  separatePenalty: 300,
  dayPenalty: 60,
  nonePenalty: 120,
  loadFactor: 0.5,
  volunteerSpread: 25,
  unplaced: -1000,
};

// Spec §4 defaults, 2026 session times (Thursday 7:30a / 12:30p / 5:30p, then Friday).
export const DEFAULT_ARRIVAL_TABLE: Record<ArrivalId, number> = {
  'tuesday-or-earlier': 1,
  'wednesday-by-noon': 1,
  'wednesday-before-8pm': 1,
  'wednesday-after-8pm': 2,
  'sometime-thursday': 4,
  'friday-before-5pm': 6,
};

// 2026 numbers: Orange 75, Green 92, Red and Yellow 85 (Julia 2026-11-01).
export const DEFAULT_FALLBACK_CAPS: Record<string, number> = { orange: 75, green: 92, red: 85, yellow: 85 };

export const DEFAULT_SESSIONS: SaSessionDef[] = [
  { number: 1, day: 'thu', start: '07:30' },
  { number: 2, day: 'thu', start: '12:30' },
  { number: 3, day: 'thu', start: '17:30' },
  { number: 4, day: 'fri', start: '07:30' },
  { number: 5, day: 'fri', start: '12:30' },
  { number: 6, day: 'fri', start: '17:30' },
];

export const WAG_APPARATUS = ['VT', 'UB', 'BB', 'FX'];
export const MAG_APPARATUS = ['FX', 'PH', 'SR', 'VT', 'PB', 'HB'];
export const TNT_APPARATUS = ['TR', 'DM', 'TU', 'SY'];

// 2027 gyms (spec §2): Platinum = Green, Diamond = Red, MAG = Orange, T&T = Purple; Yellow is shared by Silver/Gold and
// Sapphire/Infinity sessions, and Session 3 is always Sapphire/Infinity (cap 80). Gold joined Silver 2026-11-02 (Julia).
export const DEFAULT_GYMS: SaGym[] = [
  { id: 'orange', name: 'Orange', colour: 'orange', discipline: 'MAG', levelIds: ['Dev', 'Int', 'Adv'], apparatus: MAG_APPARATUS, cap: null },
  { id: 'green', name: 'Green', colour: 'green', discipline: 'WAG', levelIds: ['Platinum'], apparatus: WAG_APPARATUS, cap: null },
  { id: 'red', name: 'Red', colour: 'red', discipline: 'WAG', levelIds: ['Diamond'], apparatus: WAG_APPARATUS, cap: null },
  {
    id: 'yellow',
    name: 'Yellow',
    colour: 'yellow',
    discipline: 'WAG',
    levelIds: ['Silver', 'Gold', 'Sapphire', 'Infinity'],
    apparatus: WAG_APPARATUS,
    cap: null,
    groups: [
      { id: 'silver', name: 'Silver/Gold', levelIds: ['Silver', 'Gold'], cap: null },
      { id: 'si', name: 'Sapphire/Infinity', levelIds: ['Sapphire', 'Infinity'], cap: 80 },
    ],
    groupLocks: { 3: 'si' },
  },
  { id: 'purple', name: 'Purple', colour: 'purple', discipline: 'TNT', levelIds: ['NF', 'IF', 'HF'], apparatus: TNT_APPARATUS, cap: 60 },
];

// GymACT: 10 routines on every MAG apparatus in Orange Session 6 (Julia 2026-11-01).
export const DEFAULT_RESERVED: SaReserved[] = [{ label: 'GymACT', gym: 'orange', session: 6, perApparatus: 10 }];

export function defaultSettings(): SaSettings {
  return {
    sessions: DEFAULT_SESSIONS.map((s) => ({ ...s })),
    gyms: DEFAULT_GYMS.map((g) => ({
      ...g,
      levelIds: [...g.levelIds],
      apparatus: [...g.apparatus],
      groups: g.groups?.map((x) => ({ ...x, levelIds: [...x.levelIds] })),
      groupLocks: g.groupLocks ? { ...g.groupLocks } : undefined,
    })),
    arrivalTable: { ...DEFAULT_ARRIVAL_TABLE },
    reserved: DEFAULT_RESERVED.map((r) => ({ ...r })),
    fallbackCaps: { ...DEFAULT_FALLBACK_CAPS },
    timeBands: { afternoonFrom: '12:00', eveningFrom: '17:00' },
    weights: { ...DEFAULT_WEIGHTS },
  };
}

/** A plan saved before Gold joined Yellow (2026-11-02) keeps its own gyms: give its Silver-only group Gold too. */
export function withGoldInSilver(gyms: SaGym[]): SaGym[] {
  return gyms.map((g) => {
    const silver = g.groups?.find((x) => x.id === 'silver');
    if (g.discipline !== 'WAG' || !silver || silver.levelIds.includes('Gold') || g.levelIds.includes('Gold')) return g;
    return {
      ...g,
      levelIds: [...g.levelIds, 'Gold'],
      groups: g.groups!.map((x) => (x !== silver ? x : { ...x, name: x.name === 'Silver' ? 'Silver/Gold' : x.name, levelIds: [...x.levelIds, 'Gold'] })),
    };
  });
}
