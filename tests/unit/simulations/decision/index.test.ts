import { describe, expect, it } from 'vitest';
import * as decision from '../../../../src/simulations/decision';

describe('Decision module public API', () => {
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
});
