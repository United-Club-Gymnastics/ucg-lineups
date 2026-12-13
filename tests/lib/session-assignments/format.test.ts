// Copied from ucg-platform@e62f98a5 src/lib/session-assignments/format.test.ts — keep in sync by hand
import { describe, expect, it } from 'vitest';
import { fmtStart, sessionShort } from '../../../src/lib/session-assignments/format';

describe('format', () => {
  it('formats 24h starts', () => {
    expect(fmtStart('07:30')).toBe('7:30 am');
    expect(fmtStart('12:30')).toBe('12:30 pm');
    expect(fmtStart('00:05')).toBe('12:05 am');
    expect(fmtStart('17:30')).toBe('5:30 pm');
    expect(sessionShort({ number: 4, day: 'fri', start: '07:30' })).toBe('4 · Fri 7:30 am');
  });
});
