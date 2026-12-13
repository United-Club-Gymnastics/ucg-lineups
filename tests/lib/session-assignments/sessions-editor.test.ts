import { describe, expect, it } from 'vitest';
import { defaultSettings } from '../../../src/lib/session-assignments/defaults';
import { addSession, assignedCount, moveSession, removeSession, reservedCount, setGymTime, updateSession, type SessionsState } from '../../../src/lib/session-assignments/sessions-editor';

function state(): SessionsState {
  const settings = defaultSettings();
  return {
    settings,
    plan: {
      assignments: {
        a: { session: 1, manual: true, volunteer: false },
        b: { session: 3, manual: false, volunteer: false, available: [1, 3, 4] },
        c: { session: 3, manual: true, volunteer: true },
        d: { session: 6, manual: false, volunteer: false },
        e: { session: null, manual: false, volunteer: false, available: [2, 3] },
      },
      groupTypes: { yellow: { 1: 'silver', 3: 'si', 5: 'silver' } },
    },
    synchroPicks: { 'x|y': 3, 'p|q': 5 },
  };
}
const nums = (s: SessionsState) => s.settings.sessions.map((x) => x.number);

describe('sessions editor', () => {
  it('adds a session at the end, numbered N+1, copying the last day and start', () => {
    const s = addSession(state());
    expect(nums(s)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(s.settings.sessions[6]).toEqual({ number: 7, day: 'fri', start: '17:30' });
  });

  it('counts the lines and reserved rows tied to a session', () => {
    expect(assignedCount(state().plan, 3)).toBe(2);
    expect(assignedCount(state().plan, 2)).toBe(0);
    expect(reservedCount(state().settings, 6)).toBe(1); // GymACT
  });

  it('removing a session renumbers, clears its lines and shifts everything after it', () => {
    const s = removeSession(state(), 3);
    expect(nums(s)).toEqual([1, 2, 3, 4, 5]);
    expect(s.settings.sessions[2].start).toBe('07:30'); // old session 4 is now 3
    expect(s.plan.assignments.a).toMatchObject({ session: 1, manual: true });
    expect(s.plan.assignments.b).toMatchObject({ session: null, manual: false, available: [1, 3] }); // 3 gone, 4 -> 3
    expect(s.plan.assignments.c).toMatchObject({ session: null, manual: false, volunteer: true });
    expect(s.plan.assignments.d.session).toBe(5);
    expect(s.plan.assignments.e.available).toEqual([2]);
    expect(s.plan.groupTypes.yellow).toEqual({ 1: 'silver', 4: 'silver' });
    expect(s.settings.gyms.find((g) => g.id === 'yellow')?.groupLocks).toEqual({}); // the session-3 lock went with it
    expect(s.synchroPicks).toEqual({ 'p|q': 4 });
    expect(s.settings.reserved[0].session).toBe(5); // GymACT followed session 6
  });

  it('drops reserved rows for the removed session and points arrival entries at its replacement', () => {
    const s = removeSession(state(), 6);
    expect(s.settings.reserved).toEqual([]);
    expect(s.settings.arrivalTable['friday-before-5pm']).toBe(5); // was 6, last session gone
    expect(removeSession(state(), 4).settings.arrivalTable['sometime-thursday']).toBe(4); // old 5 slides into 4
  });

  it('never removes the last session', () => {
    let s = state();
    for (let i = 0; i < 5; i++) s = removeSession(s, 1);
    expect(nums(s)).toEqual([1]);
    expect(removeSession(s, 1)).toBe(s);
  });

  it('moving a session takes its lines and locks along', () => {
    const s = moveSession(state(), 3, 1); // 3 <-> 4
    expect(s.settings.sessions.map((x) => `${x.day}${x.start}`)[2]).toBe('fri07:30');
    expect(nums(s)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(s.plan.assignments.b).toMatchObject({ session: 4, available: [1, 3, 4] }); // 3->4, 4->3, sorted
    expect(s.plan.assignments.a.session).toBe(1);
    expect(s.plan.groupTypes.yellow).toEqual({ 1: 'silver', 4: 'si', 5: 'silver' });
    expect(s.synchroPicks['x|y']).toBe(4);
    expect(s.settings.gyms.find((g) => g.id === 'yellow')?.groupLocks).toEqual({ 4: 'si' });
  });

  it('moving past either end changes nothing', () => {
    const s = state();
    expect(moveSession(s, 1, -1)).toBe(s);
    expect(moveSession(s, 6, 1)).toBe(s);
  });

  it('moves up and down as inverses', () => {
    const s = state();
    expect(moveSession(moveSession(s, 2, -1), 1, 1)).toEqual(s);
  });

  it('updates day, start and stretch; an empty stretch removes it', () => {
    let st = updateSession(defaultSettings(), 2, { day: 'fri', start: '13:00', stretch: '12:30' });
    expect(st.sessions[1]).toEqual({ number: 2, day: 'fri', start: '13:00', stretch: '12:30' });
    st = updateSession(st, 2, { stretch: undefined });
    expect(st.sessions[1]).toEqual({ number: 2, day: 'fri', start: '13:00' });
  });

  it('sets and clears per-gym times, removing empty overrides', () => {
    let st = setGymTime(defaultSettings(), 1, 'orange', 'start', '08:00');
    st = setGymTime(st, 1, 'orange', 'stretch', '07:40');
    expect(st.sessions[0].gymTimes).toEqual({ orange: { start: '08:00', stretch: '07:40' } });
    st = setGymTime(st, 1, 'orange', 'start', undefined);
    expect(st.sessions[0].gymTimes).toEqual({ orange: { stretch: '07:40' } });
    st = setGymTime(st, 1, 'orange', 'stretch', undefined);
    expect(st.sessions[0].gymTimes).toBeUndefined();
  });
});
