import { describe, expect, it } from 'vitest';
import { ValidationError } from '../../../../src/shared/errors';
import {
  DecisionSimulationTypeConfig,
  DecisionTypeInfo,
} from '../../../../src/simulations/decision/DecisionConfig';
import { DecisionSimulation } from '../../../../src/simulations/decision/DecisionSimulation';
import { DEFAULT_DECISION_CONFIG } from '../../../../src/simulations/decision/DecisionSimulationConfig';
import { MockCryptoService } from '../../../helpers/MockCryptoService';
import { expectErr, expectOk } from '../../../helpers/result-assertions';

const config = { ...DEFAULT_DECISION_CONFIG, maxProposals: 3 };
const params = {
  topic: '  Park design  ',
  createdAt: '2026-12-04T10:00:00.000Z',
  cryptoService: new MockCryptoService(),
  config,
};

describe('decision type config', () => {
  it('describes the decision type and its actions', () => {
    expect(DecisionTypeInfo).toEqual({
      type: 'decision',
      name: 'Decision',
      description: expect.stringMatching(/\S/),
      actionTypes: ['proposal', 'evaluation', 'objection'],
    });
    expect(DecisionSimulationTypeConfig).toMatchObject(DecisionTypeInfo);
  });

  it('creates a decision with the supplied config and creation time', () => {
    const decision = expectOk(DecisionSimulationTypeConfig.create(params));

    expect(decision).toBeInstanceOf(DecisionSimulation);
    expect(decision).toMatchObject({
      topic: 'Park design',
      createdAt: params.createdAt,
      config,
    });
  });

  it('uses the supplied config even when the property is not enumerable', () => {
    const input = Object.defineProperty({ ...params }, 'config', {
      enumerable: false,
    });

    const decision = expectOk(DecisionSimulationTypeConfig.create(input));

    expect(decision.config).toEqual(config);
  });

  it('returns a validation error for an invalid creation time', () => {
    const result = DecisionSimulationTypeConfig.create({
      ...params,
      createdAt: 'not a timestamp',
    });

    expect(expectErr(result)).toMatchObject({ field: 'timestamp' });
  });

  it('preserves a valid config override', () => {
    const result = DecisionSimulationTypeConfig.validateConfig(config);

    expect(expectOk(result)).toEqual(config);
  });

  it('rejects an invalid nested rule instead of using a default', () => {
    const result = DecisionSimulationTypeConfig.validateConfig({
      ...config,
      votingRules: { ...config.votingRules, approvalThreshold: 0 },
    });

    const error = expectErr(result);
    expect(error).toBeInstanceOf(ValidationError);
    expect(error).toMatchObject({ field: 'approvalThreshold' });
  });

  it('rejects a missing config instead of using defaults', () => {
    const result = DecisionSimulationTypeConfig.validateConfig(undefined);

    expect(expectErr(result)).toBeInstanceOf(ValidationError);
  });
});
