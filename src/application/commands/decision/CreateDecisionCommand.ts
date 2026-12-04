import { ValidationError } from '../../../shared/errors';
import { err, ok, type Result } from '../../../shared/result';

export interface CreateDecisionCommand {
  readonly topic: string;
  readonly minProposalsBeforeVoting?: number;
}

export function parseCreateDecisionCommand(
  input: unknown
): Result<CreateDecisionCommand, ValidationError> {
  try {
    if (
      input === null ||
      typeof input !== 'object' ||
      Array.isArray(input) ||
      Reflect.ownKeys(input).some(
        (key) => key !== 'topic' && key !== 'minProposalsBeforeVoting'
      )
    ) {
      return err(
        new ValidationError(
          'Decision command accepts only topic and minProposalsBeforeVoting',
          'command'
        )
      );
    }

    const topic: unknown = Object.getOwnPropertyDescriptor(
      input,
      'topic'
    )?.value;
    if (typeof topic !== 'string') {
      return err(new ValidationError('Topic must be text', 'topic'));
    }

    const minimum = Object.getOwnPropertyDescriptor(
      input,
      'minProposalsBeforeVoting'
    );
    const value: unknown = minimum?.value;
    if (
      (minimum && !Object.hasOwn(minimum, 'value')) ||
      (value !== undefined && typeof value !== 'number')
    ) {
      return err(
        new ValidationError(
          'Proposal minimum must be a number',
          'minProposalsBeforeVoting'
        )
      );
    }
    return ok(
      value === undefined
        ? { topic }
        : { topic, minProposalsBeforeVoting: value }
    );
  } catch {
    return err(
      new ValidationError('Could not read decision command', 'command')
    );
  }
}
