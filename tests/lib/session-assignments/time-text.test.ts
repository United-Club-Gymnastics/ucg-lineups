import { describe, expect, it } from 'vitest';
import { hmToText, textToHm } from '../../../src/lib/session-assignments/time-text';

describe('session time text', () => {
  it('shows HH:MM the Exports way', () => {
    expect(hmToText('07:30')).toBe('7:30 AM');
    expect(hmToText('12:30')).toBe('12:30 PM');
    expect(hmToText('00:05')).toBe('12:05 AM');
    expect(hmToText('17:30')).toBe('5:30 PM');
    expect(hmToText(undefined)).toBe('');
  });
  it('reads typed times (same tidying as the schedule)', () => {
    expect(textToHm('730')).toBe('07:30');
    expect(textToHm('7.30a')).toBe('07:30');
    expect(textToHm('5:30 pm')).toBe('17:30');
    expect(textToHm('19:30')).toBe('19:30');
    expect(textToHm('12:15 AM')).toBe('00:15');
    expect(textToHm('12:15 PM')).toBe('12:15');
  });
  it('empty is empty, junk is null', () => {
    expect(textToHm('  ')).toBe('');
    expect(textToHm('TBD')).toBeNull();
    expect(textToHm('25:00')).toBeNull();
  });
});
