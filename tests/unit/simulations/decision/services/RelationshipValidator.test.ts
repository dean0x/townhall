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
import {
  type DecisionActionRef,
  DecisionRelationshipValidator,
} from '../../../../../src/simulations/decision/services/RelationshipValidator';
import { callWithUncheckedArgs } from '../../../../helpers/call-with-unchecked-args';
import { expectErr, expectOk } from '../../../../helpers/result-assertions';

const validator = new DecisionRelationshipValidator();
const proposal = {
  id: 'a'.repeat(64),
  simulationId: expectOk(SimulationIdGenerator.fromHash('b'.repeat(64))),
  actionType: PROPOSAL_ACTION_TYPE,
  agentId: expectOk(
    AgentIdGenerator.fromString('00000000-0000-4000-8000-000000000001')
  ),
} as const;
const anotherProposal = { ...proposal, id: 'c'.repeat(64) };
const evaluation = {
  ...proposal,
  id: 'd'.repeat(64),
  actionType: EVALUATION_ACTION_TYPE,
  targetProposalId: proposal.id,
} as const;
const objection = {
  ...evaluation,
  id: 'e'.repeat(64),
  actionType: OBJECTION_ACTION_TYPE,
} as const;
const targetedActions: [DecisionRelationshipType, DecisionActionRef][] = [
  ['evaluates', evaluation],
  ['objects_to', objection],
];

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
  it.each(targetedActions)(
    'allows %s when the source action names the target proposal',
    (type, source) => {
      expect(validator.validate(source, [proposal], type).isOk()).toBe(true);
    }
  );

  it.each(targetedActions)(
    'rejects %s to a proposal other than the one named by the action',
    (type, source) => {
      const error = expectErr(
        validator.validate(source, [anotherProposal], type)
      );

      expect(error.field).toBe('targets');
      expect(error.message).toBe(
        'The relationship must target the proposal named by the source action'
      );
    }
  );

  it('rejects multiple targets for one evaluation', () => {
    const result = validator.validate(
      evaluation,
      [proposal, proposal],
      'evaluates'
    );

    expect(expectErr(result).field).toBe('targets');
  });

  it.each(['resolves', 'constructor', '__proto__'])(
    'names the unknown relationship type %s in the error',
    (type) => {
      const result = callWithUncheckedArgs(validator.validate, validator, [
        proposal,
        [anotherProposal],
        type,
      ]);

      expect(expectErr(result).message).toBe(
        `Unknown relationship type: ${type}`
      );
    }
  );

  it('rejects a proposal as the source of an objection', () => {
    const result = validator.validate(
      anotherProposal,
      [proposal],
      'objects_to'
    );

    expect(expectErr(result).field).toBe('source');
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
