export const DECISION_RECORD_BYTE_BUDGET = 9_999_999;

export function decisionCompletionReserve(
  participants: number,
  proposals: number
): number {
  // In two-space JSON, each ballot ID uses at most 78 bytes: ten spaces,
  // two quotes, 64 hex digits, a comma, and a newline. A ballot's other
  // fields and syntax use at most 192 bytes, with a 36-byte agent ID and
  // a 27-byte timestamp. Allow 512 bytes for the envelope, array, and result.
  return 512 + participants * (192 + 78 * proposals);
}

const utf8 = new TextEncoder();

export function decisionContentBytes(decision: object): number {
  // The data member sets the same indentation as the complete record.
  return utf8.encode(JSON.stringify({ data: decision }, null, 2)).byteLength;
}
