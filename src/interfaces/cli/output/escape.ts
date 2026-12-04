import {
  escapeControlChars,
  INVISIBLE_FORMAT_CHARS,
} from '../../../shared/text';

const invisibleFormatChar = new RegExp(INVISIBLE_FORMAT_CHARS.source, 'u');

/** Show non-printable characters as visible codes. Keep line feeds in content. */
export function escapeControl(
  text: string,
  mode: 'inline' | 'content' = 'inline'
): string {
  // Reuse the shared control character format and invisible character set.
  const escaped =
    mode === 'content'
      ? text.split('\n').map(escapeControlChars).join('\n')
      : escapeControlChars(text);

  if (!invisibleFormatChar.test(escaped)) {
    return escaped;
  }

  return escaped.replace(
    INVISIBLE_FORMAT_CHARS,
    (character) => `\\u${character.charCodeAt(0).toString(16).padStart(4, '0')}`
  );
}
