import { describe, expect, it } from 'vitest';
import { hasControlChars } from '../../../src/shared/text';

const controlCodes = [
  ...Array.from({ length: 32 }, (_, code) => code),
  ...Array.from({ length: 33 }, (_, code) => code + 0x7f),
];

describe('hasControlChars', () => {
  it('detects every C0, DEL, and C1 control character by default', () => {
    const missed = controlCodes.filter(
      (code) => !hasControlChars(`before${String.fromCharCode(code)}after`)
    );

    expect(missed).toEqual([]);
  });

  it('permits only tab and newline among control characters in content', () => {
    const permitted = controlCodes.filter(
      (code) =>
        !hasControlChars(String.fromCharCode(code), { allowNewlineTab: true })
    );

    expect(permitted).toEqual([0x09, 0x0a]);
  });

  it('does not flag printable ASCII or other Unicode characters', () => {
    expect(hasControlChars(' ~ ñ雪')).toBe(false);
  });
});
