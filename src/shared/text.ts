/** Match invisible format characters for title comparison, including joiners. */
export const INVISIBLE_FORMAT_CHARS =
  /[\u200b-\u200d\u2028\u2029\u202a-\u202e\u2060\u2066-\u2069\u2800\u3164]/gu;

function isControlCode(code: number): boolean {
  return code <= 0x1f || (code >= 0x7f && code <= 0x9f);
}

/**
 * Detect C0, DEL, and C1 controls. Allow tab and newline only on request.
 *
 * @example
 * hasControlChars('a\nb'); // true
 * hasControlChars('a\nb', { allowNewlineTab: true }); // false
 */
export function hasControlChars(
  text: string,
  { allowNewlineTab = false }: { readonly allowNewlineTab?: boolean } = {}
): boolean {
  for (let index = 0, count = text.length; index < count; index++) {
    const code = text.charCodeAt(index);
    if (
      isControlCode(code) &&
      !(allowNewlineTab && (code === 0x09 || code === 0x0a))
    ) {
      return true;
    }
  }
  return false;
}

const invisibleFormatChar = new RegExp(INVISIBLE_FORMAT_CHARS.source, 'u');
const displayMatches = new RegExp(
  `\\p{RGI_Emoji_ZWJ_Sequence}|(${INVISIBLE_FORMAT_CHARS.source})`,
  'gv'
);

const wordJoiners = [
  'Arabic',
  'Syriac',
  'Devanagari',
  'Bengali',
  'Gurmukhi',
  'Gujarati',
  'Oriya',
  'Tamil',
  'Telugu',
  'Kannada',
  'Malayalam',
  'Sinhala',
  'Myanmar',
  'Khmer',
].map((script) => {
  const letter = `[\\p{Letter}&&\\p{Script_Extensions=${script}}]`;
  // A letter can have a mark, such as a virama, before the joiner.
  return new RegExp(
    `(?<=${letter}\\p{Mark}*)[\\u200c\\u200d](?=${letter})`,
    'vy'
  );
});

function visibleCode(code: number): string {
  return `\\u${code.toString(16).padStart(4, '0')}`;
}

/** Show control and invisible format characters as codes, except joiners in context. */
export function escapeControlChars(text: string): string {
  let escaped = '';
  for (let index = 0, count = text.length; index < count; index++) {
    const code = text.charCodeAt(index);
    escaped += isControlCode(code) ? visibleCode(code) : text.charAt(index);
  }
  if (!invisibleFormatChar.test(escaped)) return escaped;
  return escaped.replace(
    displayMatches,
    (match, character: string | undefined, offset: number) => {
      if (character === undefined) return match;
      const code = character.charCodeAt(0);
      if (
        (code === 0x200c || code === 0x200d) &&
        wordJoiners.some((joiner) => {
          joiner.lastIndex = offset;
          return joiner.test(escaped);
        })
      ) {
        return match;
      }
      return visibleCode(code);
    }
  );
}
