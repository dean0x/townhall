import { ValidationError } from '../../shared/errors';
import { err, type Result } from '../../shared/result';
import {
  DEFAULT_DECISION_VOTING_RULES,
  type DecisionVotingRules,
  validateDecisionVotingRules,
} from './value-objects/DecisionVotingRules';

export const MAX_DECISION_TITLE_LENGTH = 200;
export const MAX_DECISION_CONTENT_LENGTH = 10_000;
export const MAX_DECISION_PROPOSALS = 500;

// These limits apply to each decision and do not belong to its config.
export const MAX_DECISION_EVALUATIONS = 5_000;
export const MAX_DECISION_OBJECTIONS = 5_000;
export const MAX_DECISION_PARTICIPANTS = 500;

export interface DecisionSimulationConfig {
  readonly minProposalsBeforeVoting: number;
  readonly maxTitleLength: number;
  readonly maxContentLength: number;
  readonly maxProposals: number;
  readonly votingMechanism: 'approval';
  readonly requireNoBlockingObjections: boolean;
  readonly votingRules: DecisionVotingRules;
}

export const DEFAULT_DECISION_CONFIG: DecisionSimulationConfig = Object.freeze({
  minProposalsBeforeVoting: 2,
  maxTitleLength: MAX_DECISION_TITLE_LENGTH,
  maxContentLength: MAX_DECISION_CONTENT_LENGTH,
  maxProposals: MAX_DECISION_PROPOSALS,
  votingMechanism: 'approval',
  requireNoBlockingObjections: true,
  votingRules: DEFAULT_DECISION_VOTING_RULES,
});

/**
 * Parse a complete config without defaults or coercion.
 * @example validateDecisionConfig({ ...DEFAULT_DECISION_CONFIG, maxProposals: 10 })
 */
export function validateDecisionConfig(
  input: unknown
): Result<DecisionSimulationConfig, ValidationError> {
  try {
    if (input === null || typeof input !== 'object' || Array.isArray(input)) {
      return err(
        new ValidationError('Decision config must be an object', 'config')
      );
    }
    const config = parseConfigFields(input);
    if (config.isErr()) return config;

    const fields = Reflect.ownKeys(input);
    if (
      fields.length !== Object.keys(DEFAULT_DECISION_CONFIG).length ||
      fields.some((field) => !Object.hasOwn(DEFAULT_DECISION_CONFIG, field))
    ) {
      return err(
        new ValidationError(
          'Decision config must have only the supported fields',
          'config'
        )
      );
    }
    return config;
  } catch {
    return err(new ValidationError('Could not read decision config', 'config'));
  }
}

function parseConfigFields(
  input: object
): Result<DecisionSimulationConfig, ValidationError> {
  const maxProposals = readField(input, 'maxProposals');
  if (!isIntegerInRange(maxProposals, MAX_DECISION_PROPOSALS)) {
    return rangeError('maxProposals', MAX_DECISION_PROPOSALS);
  }
  const minProposalsBeforeVoting = readField(input, 'minProposalsBeforeVoting');
  if (!isIntegerInRange(minProposalsBeforeVoting, maxProposals)) {
    return rangeError('minProposalsBeforeVoting', maxProposals);
  }
  const maxTitleLength = readField(input, 'maxTitleLength');
  if (!isIntegerInRange(maxTitleLength, MAX_DECISION_TITLE_LENGTH)) {
    return rangeError('maxTitleLength', MAX_DECISION_TITLE_LENGTH);
  }
  const maxContentLength = readField(input, 'maxContentLength');
  if (!isIntegerInRange(maxContentLength, MAX_DECISION_CONTENT_LENGTH)) {
    return rangeError('maxContentLength', MAX_DECISION_CONTENT_LENGTH);
  }
  const votingMechanism = readField(input, 'votingMechanism');
  if (votingMechanism !== 'approval') {
    return err(
      new ValidationError('votingMechanism must be approval', 'votingMechanism')
    );
  }
  const requireNoBlockingObjections = readField(
    input,
    'requireNoBlockingObjections'
  );
  if (typeof requireNoBlockingObjections !== 'boolean') {
    return err(
      new ValidationError(
        'requireNoBlockingObjections must be a boolean',
        'requireNoBlockingObjections'
      )
    );
  }

  return validateDecisionVotingRules(readField(input, 'votingRules')).map(
    (votingRules) =>
      Object.freeze({
        minProposalsBeforeVoting,
        maxTitleLength,
        maxContentLength,
        maxProposals,
        votingMechanism,
        requireNoBlockingObjections,
        votingRules,
      })
  );
}

function readField(
  input: object,
  field: keyof DecisionSimulationConfig
): unknown {
  const descriptor = Object.getOwnPropertyDescriptor(input, field);
  return descriptor && Object.hasOwn(descriptor, 'value')
    ? descriptor.value
    : undefined;
}

function isIntegerInRange(value: unknown, max: number): value is number {
  return (
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= 1 &&
    value <= max
  );
}

function rangeError(field: keyof DecisionSimulationConfig, max: number) {
  return err(
    new ValidationError(`${field} must be an integer from 1 to ${max}`, field)
  );
}
