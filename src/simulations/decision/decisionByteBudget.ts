import { MAX_RESOLUTION_NOTE_LENGTH } from './entities/actionFields';

export const DECISION_RECORD_BYTE_BUDGET = 9_999_999;

// A resolution's fields and indentation use at most 256 bytes without the
// note text. JSON escapes can use six bytes per code point.
const RESOLUTION_BYTES = 256 + 6 * MAX_RESOLUTION_NOTE_LENGTH;

export function decisionCompletionReserve(
  participants: number,
  proposals: number,
  requiredProposals: number,
  openBlockers: number
): number {
  const missing = Math.max(0, requiredProposals - proposals);
  // Only one participant is necessary. Reserve 50 bytes for the first ID.
  const firstParticipant = participants === 0 ? 50 : 0;
  // Each missing proposal adds only its ID (at most 80 bytes with syntax).
  // The proposal text goes in its own object. Reserve ballots at the width
  // after the missing proposals arrive, so those proposals use their reserve.
  const fullBallot = 192 + 78 * (proposals + missing);
  // Each ballot ID takes up to 78 bytes (indent, quotes, hex ID, comma, LF).
  // The remaining fields fit in 192 bytes, including the agent ID and time.
  // The fixed 512 bytes cover the envelope, ballot list syntax, and result.
  return (
    512 +
    Math.max(1, participants) * fullBallot +
    firstParticipant +
    80 * missing +
    RESOLUTION_BYTES * openBlockers
  );
}

const utf8 = new TextEncoder();

export function decisionContentBytes(decision: object): number {
  // The data member sets the same indentation as the complete record.
  return utf8.encode(JSON.stringify({ data: decision }, null, 2)).byteLength;
}
