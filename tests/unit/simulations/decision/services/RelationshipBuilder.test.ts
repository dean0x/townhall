import { describe, expect, it } from 'vitest';
import { RelationshipGraph } from '../../../../../src/core/relationships';
import { SimulationIdGenerator } from '../../../../../src/core/value-objects/SimulationId';
import {
  BusinessRuleError,
  ValidationError,
} from '../../../../../src/shared/errors';
import * as decision from '../../../../../src/simulations/decision';
import { expectErr, expectOk } from '../../../../helpers/result-assertions';

const maxRelationships =
  decision.MAX_DECISION_EVALUATIONS +
  decision.MAX_DECISION_OBJECTIONS +
  2 * decision.MAX_DECISION_PROPOSALS * (decision.MAX_DECISION_PROPOSALS - 1);

const base = {
  simulationId: expectOk(SimulationIdGenerator.fromHash('0'.repeat(64))),
};
const first = { ...base, id: 'a'.repeat(64), actionType: 'proposal' } as const;
const second = { ...first, id: 'b'.repeat(64) };
const third = { ...first, id: 'c'.repeat(64) };
const evaluation = {
  ...base,
  id: 'd'.repeat(64),
  actionType: 'evaluation',
  targetProposalId: first.id,
} as const;
const objection = {
  ...base,
  id: 'e'.repeat(64),
  actionType: 'objection',
  targetProposalId: first.id,
} as const;

function makeBuilder() {
  expect(decision.DecisionRelationshipBuilder).toBeTypeOf('function');
  return new decision.DecisionRelationshipBuilder(
    new RelationshipGraph(),
    new decision.DecisionRelationshipValidator()
  );
}

describe('DecisionRelationshipBuilder', () => {
  it('creates a graph edge from a valid evaluation to a proposal', () => {
    const edge = expectOk(
      makeBuilder().createRelationship(evaluation, first, 'evaluates', [])
    );

    expect(edge).toEqual({
      fromId: evaluation.id,
      toIds: [first.id],
      type: 'evaluates',
    });
  });

  it('rejects a proposal that tries to create an evaluation relationship', () => {
    const result = makeBuilder().createRelationship(
      first,
      second,
      'evaluates',
      []
    );

    expect(expectErr(result)).toBeInstanceOf(ValidationError);
  });

  it('rejects a relationship to another decision', () => {
    const target = {
      ...first,
      simulationId: expectOk(SimulationIdGenerator.fromHash('1'.repeat(64))),
    };

    const result = makeBuilder().createRelationship(
      evaluation,
      target,
      'evaluates',
      []
    );

    expect(expectErr(result).message).toContain('same simulation');
  });

  it.each<[decision.DecisionActionRef, decision.DecisionActionRef]>([
    [{ ...second, id: 'short' }, first],
    [second, { ...first, id: 'A'.repeat(64) }],
  ])('rejects an invalid source or target hash', (source, target) => {
    const result = makeBuilder().createRelationship(
      source,
      target,
      'depends_on',
      []
    );

    expect(expectErr(result).message).toContain(
      'Invalid SHA-256 hash format for ActionId'
    );
  });

  it('creates the last edge that fits the decision limit', () => {
    const edges = new Array<never>(maxRelationships - 1);

    const result = makeBuilder().createRelationship(
      evaluation,
      first,
      'evaluates',
      edges
    );

    expect(result.isOk()).toBe(true);
  });

  it('rejects a new edge when the decision is at the edge limit', () => {
    const edges = new Array<never>(maxRelationships);

    const result = makeBuilder().createRelationship(
      evaluation,
      first,
      'evaluates',
      edges
    );

    expect(expectErr(result)).toMatchObject({
      field: 'relationships',
      message: `Decision can have at most ${maxRelationships} relationships`,
    });
  });

  it('queries a decision at the edge limit', () => {
    const edges = new Array<never>(maxRelationships);
    const proposalId = expectOk(
      decision.ProposalIdGenerator.fromHash(first.id)
    );

    const result = makeBuilder().findTargeting(proposalId, edges);

    expect(expectOk(result)).toEqual([]);
  });

  it('rejects a query when the decision exceeds the edge limit', () => {
    const edges = new Array<never>(maxRelationships + 1);
    const proposalId = expectOk(
      decision.ProposalIdGenerator.fromHash(first.id)
    );

    const result = makeBuilder().getRelatedEntities(proposalId, edges);

    expect(expectErr(result)).toMatchObject({
      field: 'relationships',
      message: `Decision can have at most ${maxRelationships} relationships`,
    });
  });

  it('rejects a new edge when one supplied edge exceeds the target limit', () => {
    const builder = makeBuilder();
    const prior = expectOk(
      builder.createRelationship(third, second, 'supersedes', [])
    );
    const edges = [{ ...prior, toIds: new Array<never>(maxRelationships + 1) }];

    const result = builder.createRelationship(
      second,
      first,
      'supersedes',
      edges
    );

    expect(result.isErr()).toBe(true);
    expect(expectErr(result)).toMatchObject({
      field: 'relationships',
      message: `Decision can have at most ${maxRelationships} relationship targets`,
    });
  });

  it('rejects a new edge when the sum of supplied targets leaves no room', () => {
    const builder = makeBuilder();
    const prior = expectOk(
      builder.createRelationship(third, second, 'depends_on', [])
    );
    const edges = [
      { ...prior, toIds: new Array<never>(maxRelationships - 1) },
      prior,
    ];

    const result = builder.createRelationship(
      evaluation,
      first,
      'evaluates',
      edges
    );

    expect(result.isErr()).toBe(true);
    expect(expectErr(result)).toMatchObject({
      field: 'relationships',
      message: `Decision can have at most ${maxRelationships} relationship targets`,
    });
  });

  it('rejects a query when one supplied edge exceeds the target limit', () => {
    const builder = makeBuilder();
    const prior = expectOk(
      builder.createRelationship(third, second, 'depends_on', [])
    );
    const edges = [{ ...prior, toIds: new Array<never>(maxRelationships + 1) }];
    const proposalId = expectOk(
      decision.ProposalIdGenerator.fromHash(first.id)
    );

    const result = builder.findTargeting(proposalId, edges);

    expect(result.isErr()).toBe(true);
    expect(expectErr(result)).toMatchObject({
      field: 'relationships',
      message: `Decision can have at most ${maxRelationships} relationship targets`,
    });
  });

  it('finds an edge by its second target', () => {
    const builder = makeBuilder();
    const towardSecond = expectOk(
      builder.createRelationship(third, second, 'depends_on', [])
    );
    const towardFirst = expectOk(
      builder.createRelationship(third, first, 'depends_on', [])
    );
    const edge = {
      ...towardSecond,
      toIds: [...towardSecond.toIds, ...towardFirst.toIds],
    };
    const proposalId = expectOk(
      decision.ProposalIdGenerator.fromHash(first.id)
    );

    const result = builder.findTargeting(proposalId, [edge]);

    expect(expectOk(result)).toEqual([edge]);
  });

  it('rejects the edge that closes an indirect supersession cycle', () => {
    const builder = makeBuilder();
    const oldEdges = [
      expectOk(builder.createRelationship(second, first, 'supersedes', [])),
      expectOk(builder.createRelationship(third, second, 'supersedes', [])),
    ];

    const result = builder.createRelationship(
      first,
      third,
      'supersedes',
      oldEdges
    );

    const error = expectErr(result);
    expect(error).toBeInstanceOf(BusinessRuleError);
    expect(error.message).toBe('Circular reference detected in relationships');
  });

  it('accepts a supersession edge that extends an acyclic chain', () => {
    const builder = makeBuilder();
    const prior = expectOk(
      builder.createRelationship(third, second, 'supersedes', [])
    );

    const result = builder.createRelationship(second, first, 'supersedes', [
      prior,
    ]);

    expect(result.isOk()).toBe(true);
  });

  it('does not count a dependency as part of a supersession cycle', () => {
    const builder = makeBuilder();
    const dependency = expectOk(
      builder.createRelationship(first, second, 'depends_on', [])
    );

    const result = builder.createRelationship(second, first, 'supersedes', [
      dependency,
    ]);

    expect(result.isOk()).toBe(true);
  });

  it('lists incoming evaluations, objections and the superseding proposal', () => {
    const builder = makeBuilder();
    const edges = Object.freeze([
      expectOk(builder.createRelationship(evaluation, first, 'evaluates', [])),
      expectOk(builder.createRelationship(objection, first, 'objects_to', [])),
      expectOk(builder.createRelationship(second, first, 'supersedes', [])),
      expectOk(builder.createRelationship(third, first, 'supersedes', [])),
      expectOk(
        builder.createRelationship(
          { ...evaluation, id: 'f'.repeat(64), targetProposalId: third.id },
          third,
          'evaluates',
          []
        )
      ),
      expectOk(builder.createRelationship(first, third, 'depends_on', [])),
    ]);
    const proposalId = expectOk(
      decision.ProposalIdGenerator.fromHash(first.id)
    );

    expect(expectOk(builder.getRelatedEntities(proposalId, edges))).toEqual({
      evaluations: [evaluation.id],
      objections: [objection.id],
      supersededBy: second.id,
    });
  });

  it('lists no related entities when the proposal has no incoming edges', () => {
    const proposalId = expectOk(
      decision.ProposalIdGenerator.fromHash(first.id)
    );

    expect(expectOk(makeBuilder().getRelatedEntities(proposalId, []))).toEqual({
      evaluations: [],
      objections: [],
      supersededBy: null,
    });
  });
});
