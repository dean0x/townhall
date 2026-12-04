import {
  type VotingRules,
  validateVotingRules,
} from '../../../core/voting/VotingRules';
import { ValidationError } from '../../../shared/errors';
import { err, ok, type Result } from '../../../shared/result';
import { readDataField } from '../dataFields';

export type DecisionTieBreaker = 'first_proposed' | 'most_evaluations';

/**
 * Approval rules for a decision, with the core participation fields.
 * If `requireUnanimity` is true, every cast ballot must list the winner.
 * The approval threshold still applies. If `allowAbstention` is true, a
 * missing ballot does not break unanimity. If it is false, every participant
 * must vote. With unanimity, every participant must then list the winner.
 */
export interface DecisionVotingRules extends VotingRules {
  readonly approvalThreshold: number;
  readonly tieBreaker: DecisionTieBreaker;
  readonly countAbstentions: boolean;
}

export const DEFAULT_DECISION_VOTING_RULES: DecisionVotingRules = Object.freeze(
  {
    requireUnanimity: false,
    minimumParticipation: 0.5,
    allowAbstention: true,
    approvalThreshold: 0.5,
    tieBreaker: 'first_proposed',
    countAbstentions: false,
  }
);

/**
 * Parse a complete set of rules without defaults or coercion.
 * @example validateDecisionVotingRules({ ...DEFAULT_DECISION_VOTING_RULES, approvalThreshold: 0.75 })
 */
export function validateDecisionVotingRules(
  input: unknown
): Result<DecisionVotingRules, ValidationError> {
  try {
    if (input === null || typeof input !== 'object' || Array.isArray(input)) {
      return err(
        new ValidationError('Voting rules must be an object', 'votingRules')
      );
    }
    const fields = Reflect.ownKeys(input);
    if (
      fields.length !== Object.keys(DEFAULT_DECISION_VOTING_RULES).length ||
      fields.some(
        (field) => !Object.hasOwn(DEFAULT_DECISION_VOTING_RULES, field)
      )
    ) {
      return err(
        new ValidationError(
          'Voting rules must have only the supported fields',
          'votingRules'
        )
      );
    }
    return parseRuleFields(input);
  } catch {
    return err(
      new ValidationError('Could not read voting rules', 'votingRules')
    );
  }
}

function parseRuleFields(
  input: object
): Result<DecisionVotingRules, ValidationError> {
  const core = parseCoreRules(input);
  if (core.isErr()) return err(core.error);
  const approvalThreshold = readDataField(input, 'approvalThreshold');
  const tieBreaker = readDataField(input, 'tieBreaker');
  const countAbstentions = readDataField(input, 'countAbstentions');
  if (
    typeof approvalThreshold !== 'number' ||
    !(approvalThreshold > 0 && approvalThreshold <= 1)
  ) {
    return ruleError(
      'approvalThreshold',
      'must be greater than 0 and at most 1'
    );
  }
  if (tieBreaker !== 'first_proposed' && tieBreaker !== 'most_evaluations') {
    return ruleError(
      'tieBreaker',
      'must be first_proposed or most_evaluations'
    );
  }
  if (typeof countAbstentions !== 'boolean') {
    return ruleError('countAbstentions', 'must be a boolean');
  }

  return ok(
    Object.freeze({
      ...core.value,
      approvalThreshold,
      tieBreaker,
      countAbstentions,
    })
  );
}

function parseCoreRules(input: object): Result<VotingRules, ValidationError> {
  const requireUnanimity = readDataField(input, 'requireUnanimity');
  const minimumParticipation = readDataField(input, 'minimumParticipation');
  const allowAbstention = readDataField(input, 'allowAbstention');
  if (typeof requireUnanimity !== 'boolean') {
    return ruleError('requireUnanimity', 'must be a boolean');
  }
  if (
    typeof minimumParticipation !== 'number' ||
    !Number.isFinite(minimumParticipation)
  ) {
    return ruleError('minimumParticipation', 'must be a finite number');
  }
  if (typeof allowAbstention !== 'boolean') {
    return ruleError('allowAbstention', 'must be a boolean');
  }
  const rules = { requireUnanimity, minimumParticipation, allowAbstention };
  const coreError = validateVotingRules(rules);
  return coreError === null
    ? ok(rules)
    : err(new ValidationError(coreError, 'minimumParticipation'));
}

function ruleError(field: keyof DecisionVotingRules, message: string) {
  return err(new ValidationError(`${field} ${message}`, field));
}
