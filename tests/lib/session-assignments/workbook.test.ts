// Copied from ucg-platform@e62f98a5 src/lib/session-assignments/workbook.test.ts — keep in sync by hand
import { describe, expect, it } from 'vitest';
import { cellValue } from '../../../src/lib/session-assignments/workbook';

describe('cellValue', () => {
  it('plain values pass through, empty is null', () => {
    expect(cellValue('a')).toBe('a');
    expect(cellValue(3)).toBe(3);
    const d = new Date(0);
    expect(cellValue(d)).toBe(d);
    expect(cellValue(null)).toBeNull();
    expect(cellValue(undefined)).toBeNull();
  });
  it('rich text joins its runs; a hyperlink whose text is rich text recurses', () => {
    expect(cellValue({ richText: [{ text: 'Club ' }, { text: 'One' }] })).toBe('Club One');
    expect(cellValue({ text: 'a@b.test', hyperlink: 'mailto:a@b.test' })).toBe('a@b.test');
    expect(cellValue({ text: { richText: [{ text: 'a@' }, { text: 'b.test' }] }, hyperlink: 'mailto:a@b.test' })).toBe('a@b.test');
  });
  it('a formula gives its result (recursively); an error cell is null', () => {
    expect(cellValue({ formula: 'A1', result: 7 })).toBe(7);
    expect(cellValue({ formula: 'A1', result: { richText: [{ text: 'x' }] } })).toBe('x');
    expect(cellValue({ formula: 'A1', result: { error: '#N/A' } })).toBeNull();
    expect(cellValue({ error: '#REF!' })).toBeNull();
  });
});
