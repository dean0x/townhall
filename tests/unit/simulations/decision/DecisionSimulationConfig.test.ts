import { describe, expect, it } from 'vitest';
import { ValidationError } from '../../../../src/shared/errors';
import {
  DEFAULT_DECISION_CONFIG,
  MAX_DECISION_EVALUATIONS,
  MAX_DECISION_OBJECTIONS,
  MAX_DECISION_PARTICIPANTS,
  validateDecisionConfig,
} from '../../../../src/simulations/decision/DecisionSimulationConfig';
import { expectErr, expectOk } from '../../../helpers/result-assertions';

const defaults = {
  minProposalsBeforeVoting: 2,
  maxTitleLength: 200,
  maxContentLength: 10_000,
  maxProposals: 500,
  votingMechanism: 'approval',
  requireNoBlockingObjections: true,
  votingRules: {
    requireUnanimity: false,
    minimumParticipation: 0.5,
    allowAbstention: true,
    approvalThreshold: 0.5,
    tieBreaker: 'first_proposed',
    countAbstentions: false,
  },
};

describe('decision simulation config', () => {
  it('has frozen defaults with the configured proposal limit', () => {
    expect(DEFAULT_DECISION_CONFIG).toEqual(defaults);
    expect(Object.isFrozen(DEFAULT_DECISION_CONFIG)).toBe(true);
  });

  it('sets fixed record limits outside the config', () => {
    expect({
      evaluations: MAX_DECISION_EVALUATIONS,
      objections: MAX_DECISION_OBJECTIONS,
      participants: MAX_DECISION_PARTICIPANTS,
    }).toEqual({ evaluations: 5000, objections: 5000, participants: 500 });
  });

  it('accepts the defaults at the upper limits', () => {
    const result = validateDecisionConfig(defaults);

    expect(expectOk(result)).toEqual(defaults);
  });

  it('preserves valid overrides and returns a fresh, frozen config', () => {
    const input = {
      ...defaults,
      minProposalsBeforeVoting: 1,
      maxTitleLength: 1,
      maxContentLength: 1,
      maxProposals: 1,
      requireNoBlockingObjections: false,
      votingRules: {
        ...defaults.votingRules,
        tieBreaker: 'most_evaluations',
        approvalThreshold: 0.75,
      },
    };

    const result = validateDecisionConfig(input);
    const config = expectOk(result);

    expect(config).toEqual(input);
    expect(config).not.toBe(input);
    expect(Object.isFrozen(config)).toBe(true);
    expect(Object.isFrozen(input)).toBe(false);
    expect(config.votingRules).not.toBe(input.votingRules);
    expect(Object.isFrozen(config.votingRules)).toBe(true);
    expect(Object.isFrozen(input.votingRules)).toBe(false);
  });

  it('rejects an invalid nested rule instead of replacing it', () => {
    const input = {
      ...defaults,
      votingRules: { ...defaults.votingRules, approvalThreshold: 0 },
    };

    expect(expectErr(validateDecisionConfig(input))).toMatchObject({
      field: 'approvalThreshold',
    });
  });

  it('requires a stored votingRules field without a call to its getter', () => {
    let reads = 0;
    const input = {
      ...defaults,
      get votingRules() {
        reads += 1;
        return defaults.votingRules;
      },
    };

    expect(expectErr(validateDecisionConfig(input))).toMatchObject({
      field: 'votingRules',
    });
    expect(reads).toBe(0);
  });

  it('rejects a config without voting rules', () => {
    const input = {
      minProposalsBeforeVoting: 2,
      maxTitleLength: 200,
      maxContentLength: 10_000,
      maxProposals: 500,
      votingMechanism: 'approval',
      requireNoBlockingObjections: true,
    };

    expect(expectErr(validateDecisionConfig(input))).toMatchObject({
      field: 'votingRules',
    });
  });

  it.each([
    ['minProposalsBeforeVoting', 0],
    ['minProposalsBeforeVoting', 2.5],
    ['minProposalsBeforeVoting', 501],
    ['minProposalsBeforeVoting', '2'],
    ['maxProposals', 0],
    ['maxProposals', 2.5],
    ['maxProposals', 501],
    ['maxTitleLength', 0],
    ['maxTitleLength', 1.5],
    ['maxTitleLength', 201],
    ['maxContentLength', 0],
    ['maxContentLength', 1.5],
    ['maxContentLength', 10_001],
    ['votingMechanism', 'ranked'],
    ['votingMechanism', 'majority'],
    ['requireNoBlockingObjections', 'true'],
  ])('rejects %s with value %j', (field, value) => {
    const result = validateDecisionConfig({ ...defaults, [field]: value });
    const error = expectErr(result);

    expect(error).toBeInstanceOf(ValidationError);
    expect(error).toHaveProperty('field', field);
  });

  it('checks the minimum against the supplied maximum', () => {
    const result = validateDecisionConfig({ ...defaults, maxProposals: 1 });
    const error = expectErr(result);

    expect(error).toBeInstanceOf(ValidationError);
    expect(error).toHaveProperty('field', 'minProposalsBeforeVoting');
  });

  it.each([[undefined], [null], [[]], ['approval'], [{ maxProposals: 500 }]])(
    'rejects incomplete or non-object input %j without adding defaults',
    (input) => {
      const result = validateDecisionConfig(input);

      expect(expectErr(result)).toBeInstanceOf(ValidationError);
    }
  );

  it('rejects an attempt to set a fixed record limit in the config', () => {
    const result = validateDecisionConfig({ ...defaults, maxEvaluations: 1 });

    expect(expectErr(result)).toBeInstanceOf(ValidationError);
  });

  it('rejects inherited config fields', () => {
    const result = validateDecisionConfig(Object.create(defaults));

    expect(expectErr(result)).toMatchObject({ field: 'maxProposals' });
  });

  it('rejects an unknown symbol field', () => {
    const input = { ...defaults, [Symbol('extra')]: 1 };

    expect(expectErr(validateDecisionConfig(input))).toMatchObject({
      field: 'config',
    });
  });

  it('rejects an accessor without calling it', () => {
    let reads = 0;
    const input = {
      ...defaults,
      get maxTitleLength() {
        reads += 1;
        return 200;
      },
    };

    const result = validateDecisionConfig(input);

    expect(expectErr(result)).toBeInstanceOf(ValidationError);
    expect(reads).toBe(0);
  });

  it('returns a validation error if it cannot read the input fields', () => {
    const input = new Proxy(defaults, {
      getOwnPropertyDescriptor() {
        throw new Error('Cannot read property');
      },
    });

    const result = validateDecisionConfig(input);

    expect(expectErr(result)).toBeInstanceOf(ValidationError);
  });
});
