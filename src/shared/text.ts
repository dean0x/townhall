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
    const isControl = code <= 0x1f || (code >= 0x7f && code <= 0x9f);
    if (isControl && !(allowNewlineTab && (code === 0x09 || code === 0x0a))) {
      return true;
    }
  }
  return false;
}
