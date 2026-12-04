/**
 * Match invisible format characters. The later display escape step must use this same constant.
 */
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

/** Escape C0, DEL, and C1 controls as visible Unicode escape sequences. */
export function escapeControlChars(text: string): string {
  let escaped = '';
  for (let index = 0, count = text.length; index < count; index++) {
    const code = text.charCodeAt(index);
    escaped += isControlCode(code)
      ? `\\u${code.toString(16).padStart(4, '0')}`
      : text.charAt(index);
  }
  return escaped;
}
