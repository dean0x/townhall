import { describe, expect, it } from 'vitest';
import { parseCreateDecisionCommand } from '../../../../../src/application/commands/decision/CreateDecisionCommand';
import { ValidationError } from '../../../../../src/shared/errors';
import { expectErr } from '../../../../helpers/result-assertions';

describe('parseCreateDecisionCommand', () => {
  it.each([
    [null, 'command'],
    ['Park design', 'command'],
    [{ topic: 42 }, 'topic'],
    [
      { topic: 'Park design', minProposalsBeforeVoting: '3' },
      'minProposalsBeforeVoting',
    ],
    [
      { topic: 'Park design', minProposalsBeforeVoting: null },
      'minProposalsBeforeVoting',
    ],
  ])('rejects %j with a validation error for %s', (input, field) => {
    const error = expectErr(parseCreateDecisionCommand(input));

    expect(error).toBeInstanceOf(ValidationError);
    expect(error.field).toBe(field);
  });
});
