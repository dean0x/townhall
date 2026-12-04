import { escapeControlChars } from '../../../shared/text';

/** Show non-printable characters as visible codes. Keep line feeds in content. */
export function escapeControl(
  text: string,
  mode: 'inline' | 'content' = 'inline'
): string {
  return mode === 'content'
    ? text.split('\n').map(escapeControlChars).join('\n')
    : escapeControlChars(text);
}
