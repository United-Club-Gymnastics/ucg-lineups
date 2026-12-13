// Copied from ucg-platform@e62f98a5 src/lib/session-assignments/request-chips.test.ts — keep in sync by hand
import { describe, expect, it } from 'vitest';
import { chipStates, requestMatch } from '../../../src/lib/session-assignments/request-chips';
import type { SaAnswers } from '../../../src/lib/session-assignments/types';

// Sessions: 1 Thu morning, 2 Thu afternoon, 3 Thu evening, 4 Fri morning, 5 Fri afternoon, 6 Fri evening
const m = {
  sessionDay: ['thu', 'thu', 'thu', 'thu', 'fri', 'fri', 'fri'] as ('thu' | 'fri')[],
  sessionTod: ['morning', 'morning', 'afternoon', 'evening', 'morning', 'afternoon', 'evening'] as ('morning' | 'afternoon' | 'evening')[],
};
const line = (day: SaAnswers['day'], time: SaAnswers['time']) => ({ answers: { arrival: null, day, time } as SaAnswers });
const all = (l: { answers: SaAnswers | null }) => [1, 2, 3, 4, 5, 6].map((n) => requestMatch(m, l, n));

describe('requestMatch', () => {
  it('right day and time = both', () => expect(requestMatch(m, line('thu', 'afternoon'), 2)).toBe('both'));
  it('right day, other time = day only', () => expect(requestMatch(m, line('thu', 'afternoon'), 1)).toBe('day'));
  it('right time on the wrong day = none', () => expect(requestMatch(m, line('thu', 'afternoon'), 5)).toBe('none'));
  it('wrong day = none', () => expect(all(line('fri', 'evening'))).toEqual(['none', 'none', 'none', 'day', 'day', 'both']));
  it('no day preference (null or none): every day fits, the time still decides', () => {
    expect(all(line('none', 'evening'))).toEqual(['day', 'day', 'both', 'day', 'day', 'both']);
    expect(all(line(null, 'evening'))).toEqual(['day', 'day', 'both', 'day', 'day', 'both']);
  });
  it('no time preference (null or none): every time fits, the day decides', () => {
    expect(all(line('thu', 'none'))).toEqual(['both', 'both', 'both', 'none', 'none', 'none']);
    expect(all(line('thu', null))).toEqual(['both', 'both', 'both', 'none', 'none', 'none']);
  });
  it('no answers at all = every session cross-hatched; "none" and "none" too', () => {
    expect(all({ answers: null })).toEqual(Array(6).fill('both'));
    expect(all(line('none', 'none'))).toEqual(Array(6).fill('both'));
  });
});

describe('chipStates', () => {
  it('lists every state', () => {
    expect(chipStates(true, 'both', true)).toBe('can make, preferred day and time, assigned');
    expect(chipStates(false, 'day', false)).toBe('can’t make, preferred day');
    expect(chipStates(false, 'none', false)).toBe('can’t make');
  });
});
