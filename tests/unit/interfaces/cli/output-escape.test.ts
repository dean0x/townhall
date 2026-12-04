import { describe, expect, it } from 'vitest';
import { escapeControl } from '../../../../src/interfaces/cli/output/escape';

describe('escapeControl', () => {
  it.each([
    ['C0 characters', [0x0000, 0x0009, 0x001f], '\\u0000\\u0009\\u001f'],
    ['DEL', [0x007f], '\\u007f'],
    ['C1 characters', [0x0080, 0x0085, 0x009f], '\\u0080\\u0085\\u009f'],
    [
      'U+202A to U+202E',
      [0x202a, 0x202b, 0x202c, 0x202d, 0x202e],
      '\\u202a\\u202b\\u202c\\u202d\\u202e',
    ],
    [
      'U+2066 to U+2069',
      [0x2066, 0x2067, 0x2068, 0x2069],
      '\\u2066\\u2067\\u2068\\u2069',
    ],
    ['U+200B', [0x200b], '\\u200b'],
    ['consecutive joiners', [0x200c, 0x200d], '\\u200c\\u200d'],
    ['U+2060', [0x2060], '\\u2060'],
    ['U+2028 and U+2029', [0x2028, 0x2029], '\\u2028\\u2029'],
    ['U+3164', [0x3164], '\\u3164'],
    ['U+2800', [0x2800], '\\u2800'],
  ])('shows %s as visible codes', (_name, codes, expected) => {
    expect(escapeControl(String.fromCodePoint(...codes))).toBe(expected);
  });

  it('shows newlines as visible codes in inline text', () => {
    expect(escapeControl('one\ntwo')).toBe('one\\u000atwo');
  });

  it('keeps line feeds but shows other non-printable characters in content', () => {
    const text = `one\r\n\ttwo${String.fromCodePoint(0x2028)}three\n`;

    expect(escapeControl(text, 'content')).toBe(
      'one\\u000d\n\\u0009two\\u2028three\n'
    );
  });

  it('keeps printable text unchanged', () => {
    const text = 'Proposal: café 📝 \\u000a';

    expect(escapeControl(text)).toBe(text);
  });
});
