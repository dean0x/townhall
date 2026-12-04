import { describe, expect, it } from 'vitest';
import { AgentIdGenerator } from '../../../../../src/core/value-objects/AgentId';
import { SimulationIdGenerator } from '../../../../../src/core/value-objects/SimulationId';
import {
  DECISION_RELATIONSHIP_TYPES,
  type DecisionRelationshipType,
  EVALUATION_ACTION_TYPE,
  MAX_DECISION_PROPOSALS,
  OBJECTION_ACTION_TYPE,
  PROPOSAL_ACTION_TYPE,
} from '../../../../../src/simulations/decision';
import { DecisionRelationshipValidator } from '../../../../../src/simulations/decision/services/RelationshipValidator';
import { expectErr, expectOk } from '../../../../helpers/result-assertions';

const validator = new DecisionRelationshipValidator();
const proposal = {
  id: 'a'.repeat(64),
  simulationId: expectOk(SimulationIdGenerator.fromHash('b'.repeat(64))),
  actionType: PROPOSAL_ACTION_TYPE,
  agentId: expectOk(
    AgentIdGenerator.fromString('00000000-0000-4000-8000-000000000001')
  ),
};
const anotherProposal = { ...proposal, id: 'c'.repeat(64) };

describe('DecisionRelationshipType', () => {
  it('lists only the four decision relationship types', () => {
    expect(DECISION_RELATIONSHIP_TYPES).toEqual([
      'evaluates',
      'objects_to',
      'supersedes',
      'depends_on',
    ]);
  });
});

describe('DecisionRelationshipValidator', () => {
  it.each<[DecisionRelationshipType, string]>([
    ['evaluates', EVALUATION_ACTION_TYPE],
    ['objects_to', OBJECTION_ACTION_TYPE],
  ])('allows %s when the agent owns both actions', (type, actionType) => {
    const source = { ...anotherProposal, actionType };

    expect(validator.validate(source, [proposal], type).isOk()).toBe(true);
  });

  it.each<DecisionRelationshipType>(['supersedes', 'depends_on'])(
    'allows %s between distinct proposals in one decision',
    (type) => {
      expect(validator.validate(anotherProposal, [proposal], type).isOk()).toBe(
        true
      );
    }
  );

  it('rejects an action that targets its own ID', () => {
    const result = validator.validate(
      proposal,
      [{ ...proposal }],
      'depends_on'
    );

    expect(expectErr(result).message).toContain('source action');
  });

  it('rejects a target in another simulation', () => {
    const target = {
      ...anotherProposal,
      simulationId: expectOk(SimulationIdGenerator.fromHash('d'.repeat(64))),
    };

    const result = validator.validate(proposal, [target], 'depends_on');

    expect(expectErr(result).message).toContain('same simulation');
  });

  it('rejects a non-proposal target after a valid target', () => {
    const evaluation = {
      ...proposal,
      id: 'e'.repeat(64),
      actionType: EVALUATION_ACTION_TYPE,
    };

    const result = validator.validate(
      proposal,
      [anotherProposal, evaluation],
      'depends_on'
    );

    expect(expectErr(result).message).toContain('must be proposals');
  });

  it('rejects an empty target list', () => {
    const result = validator.validate(proposal, [], 'depends_on');

    expect(expectErr(result).message).toContain('at least one target');
  });

  it('rejects more targets than the maximum number of proposals', () => {
    const targets = Array.from(
      { length: MAX_DECISION_PROPOSALS + 1 },
      () => anotherProposal
    );

    const result = validator.validate(proposal, targets, 'depends_on');

    expect(expectErr(result).message).toContain(
      `at most ${MAX_DECISION_PROPOSALS} targets`
    );
  });
});
