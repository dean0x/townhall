import { describe, expect, it } from 'vitest';
import type { VotingRules } from '../../../../../src/core/voting/VotingRules';
import { ValidationError } from '../../../../../src/shared/errors';
import {
  DEFAULT_DECISION_VOTING_RULES,
  validateDecisionVotingRules,
} from '../../../../../src/simulations/decision/value-objects/DecisionVotingRules';
import { expectErr, expectOk } from '../../../../helpers/result-assertions';

const coreDefaults: VotingRules = {
  requireUnanimity: false,
  minimumParticipation: 0.5,
  allowAbstention: true,
};

const defaults = {
  ...coreDefaults,
  approvalThreshold: 0.5,
  tieBreaker: 'first_proposed',
  countAbstentions: false,
};

describe('decision voting rules', () => {
  it('uses the core names and the decision defaults', () => {
    const coreRules: VotingRules = DEFAULT_DECISION_VOTING_RULES;

    expect(coreRules).toEqual(defaults);
    expect(Object.isFrozen(DEFAULT_DECISION_VOTING_RULES)).toBe(true);
    expect(expectOk(validateDecisionVotingRules(defaults))).toEqual(defaults);
  });

  it.each([0, 1])('accepts minimum participation of %s', (value) => {
    const input = {
      ...defaults,
      minimumParticipation: value,
      approvalThreshold: 1,
      tieBreaker: 'most_evaluations',
    };

    expect(expectOk(validateDecisionVotingRules(input))).toEqual(input);
  });

  it('accepts an approval threshold of 1', () => {
    const input = { ...defaults, approvalThreshold: 1 };

    expect(expectOk(validateDecisionVotingRules(input))).toEqual(input);
  });

  it.each([
    ['approvalThreshold', 0],
    ['approvalThreshold', 1.01],
    ['approvalThreshold', Number.NaN],
    ['minimumParticipation', -0.01],
    ['minimumParticipation', 1.01],
    ['minimumParticipation', Number.NaN],
    ['tieBreaker', 'random'],
    ['allowAbstention', 1],
    ['requireUnanimity', 'true'],
    ['countAbstentions', null],
  ])('rejects %s with invalid value %s', (field, value) => {
    const error = expectErr(
      validateDecisionVotingRules({ ...defaults, [field]: value })
    );

    expect(error).toBeInstanceOf(ValidationError);
    expect(error).toHaveProperty('field', field);
  });

  it('rejects inherited rule fields', () => {
    const result = validateDecisionVotingRules(Object.create(defaults));

    expect(expectErr(result)).toBeInstanceOf(ValidationError);
  });

  it('rejects unknown rule fields', () => {
    const result = validateDecisionVotingRules({ ...defaults, unused: true });

    expect(expectErr(result)).toMatchObject({ field: 'votingRules' });
  });

  it('rejects an accessor without a call to that accessor', () => {
    let reads = 0;
    const input = {
      ...defaults,
      get minimumParticipation() {
        reads += 1;
        return 0.5;
      },
    };

    expect(expectErr(validateDecisionVotingRules(input))).toBeInstanceOf(
      ValidationError
    );
    expect(reads).toBe(0);
  });

  it('returns a validation error if it cannot read the rule fields', () => {
    const input = new Proxy(defaults, {
      ownKeys() {
        throw new Error('Cannot read rule fields');
      },
    });

    expect(expectErr(validateDecisionVotingRules(input))).toMatchObject({
      field: 'votingRules',
    });
  });
});
