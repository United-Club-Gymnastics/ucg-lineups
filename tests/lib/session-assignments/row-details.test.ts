// Copied from ucg-platform@e62f98a5 src/lib/session-assignments/row-details.test.ts — keep in sync by hand
import { describe, expect, it } from 'vitest';
import { moreReasons, rowTags, surveyLines } from '../../../src/lib/session-assignments/row-details';

const base = { volunteer: false, notes: '', answers: { arrival: 'tuesday-or-earlier' as const, day: 'thu' as const, time: 'morning' as const }, conflicts: 0, synchroPartners: 0, grouping: 'none' as const };

describe('rowTags', () => {
  it('is empty for a plain line', () => {
    expect(rowTags(base)).toEqual([]);
  });
  it('lists every tag in order', () => {
    expect(rowTags({ ...base, volunteer: true, notes: 'Coach flies in late', answers: null, conflicts: 2, synchroPartners: 1, grouping: 'day' }))
      .toEqual(['Volunteer', 'Notes', 'No answers', 'Shares (2)', 'Synchro', 'Day first']);
  });
  it('ignores whitespace-only notes and names Keep apart', () => {
    expect(rowTags({ ...base, notes: '   ', grouping: 'separate' })).toEqual(['Keep apart']);
  });
});

describe('surveyLines', () => {
  it('labels arrival and preference separately', () => {
    expect(surveyLines({ arrival: 'friday-before-5pm', day: 'fri', time: 'evening' })).toEqual({ arrives: 'Friday before 5pm', prefers: 'Friday · evening' });
  });
  it('falls back for missing answers', () => {
    expect(surveyLines({ arrival: null, day: 'none', time: 'none' })).toEqual({ arrives: 'No arrival answer', prefers: 'Any day · any time' });
    expect(surveyLines({ arrival: 'sometime-thursday', day: null, time: null, earliestSession: 3 })?.arrives).toBe('First session 3');
    expect(surveyLines(null)).toBeNull();
  });
});

describe('moreReasons', () => {
  it('counts what the row does not show', () => {
    expect(moreReasons(undefined)).toBe(0);
    expect(moreReasons({ problems: ['a'] })).toBe(0);
    expect(moreReasons({ problems: ['a', 'b'], warnings: ['c'] })).toBe(2);
    expect(moreReasons({ notes: ['x', 'y'] })).toBe(2);
  });
});
