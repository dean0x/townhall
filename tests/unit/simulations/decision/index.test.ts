import { describe, expect, it } from 'vitest';
import * as decision from '../../../../src/simulations/decision';
import * as entities from '../../../../src/simulations/decision/entities';
import * as services from '../../../../src/simulations/decision/services';

describe('Decision module public API', () => {
  it('exports the aggregate, config API, and phase function', () => {
    expect(decision).toHaveProperty('DecisionSimulation', expect.any(Function));
    expect(decision).toHaveProperty('DEFAULT_DECISION_CONFIG');
    expect(decision).toHaveProperty(
      'validateDecisionConfig',
      expect.any(Function)
    );
    expect(decision).toHaveProperty('phaseOf', expect.any(Function));
  });

  it('exports the vote calculator from both barrels', () => {
    expect(services).toHaveProperty(
      'DecisionVoteCalculator',
      expect.any(Function)
    );
    expect(decision).toHaveProperty(
      'DecisionVoteCalculator',
      services.DecisionVoteCalculator
    );
  });

  it('exports the decision tokens, ID factories, and status API', () => {
    expect(Object.keys(decision)).toEqual(
      expect.arrayContaining([
        'DecisionTokens',
        'EvaluationIdGenerator',
        'ObjectionIdGenerator',
        'ProposalIdGenerator',
        'DECISION_STATUSES',
        'DecisionStatus',
        'canTransitionTo',
        'getStatusDescription',
        'isTerminalStatus',
        'isValidDecisionStatus',
        'parseDecisionStatus',
      ])
    );
  });

  it.each([
    ['Proposal', 'PROPOSAL_ACTION_TYPE', 'proposal'],
    ['Evaluation', 'EVALUATION_ACTION_TYPE', 'evaluation'],
    ['Objection', 'OBJECTION_ACTION_TYPE', 'objection'],
  ])(
    'exports %s and its action type from both barrels',
    (name, constant, value) => {
      expect(entities).toHaveProperty(name, expect.any(Function));
      expect(decision).toHaveProperty(name, Reflect.get(entities, name));
      expect(entities).toHaveProperty(constant, value);
      expect(decision).toHaveProperty(constant, value);
    }
  );
});
