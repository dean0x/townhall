import { describe, expect, it } from 'vitest';
import {
  escapeControlChars,
  hasControlChars,
  INVISIBLE_FORMAT_CHARS,
} from '../../../src/shared/text';

describe('INVISIBLE_FORMAT_CHARS for title comparison', () => {
  it.each([
    0x200b, 0x200c, 0x200d, 0x2028, 0x2029, 0x202a, 0x202b, 0x202c, 0x202d,
    0x202e, 0x2060, 0x2066, 0x2067, 0x2068, 0x2069, 0x2800, 0x3164,
  ])('matches code point %i', (code) => {
    const character = String.fromCodePoint(code);

    expect(
      `a${character}${character} b`.replace(INVISIBLE_FORMAT_CHARS, '')
    ).toBe('a b');
  });

  it('keeps letters and spaces', () => {
    expect('a b'.replace(INVISIBLE_FORMAT_CHARS, '')).toBe('a b');
  });
});

describe('escapeControlChars', () => {
  it.each([
    ['emoji with skin tone', '👩🏽‍💻'],
    ['emoji with a variation selector', '🏳️‍🌈'],
    ['Persian word', 'می‌خواهم'],
    ['Indic conjunct', 'क्‍ष'],
    ['Hebrew word with a right-to-left mark', '‏שלום'],
    ['accented word', 'café'],
  ])('keeps a %s unchanged', (_name, text) => {
    expect(escapeControlChars(text)).toBe(text);
  });

  it.each([
    ['‌', '\\u200c'],
    ['‍word', '\\u200dword'],
    ['word‌', 'word\\u200c'],
    ['a‌b‍c', 'a\\u200cb\\u200dc'],
    ['😀‍😀', '😀\\u200d😀'],
  ])(
    'shows a joiner without a valid context as a code (%j)',
    (text, expected) => {
      expect(escapeControlChars(text)).toBe(expected);
    }
  );
});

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
