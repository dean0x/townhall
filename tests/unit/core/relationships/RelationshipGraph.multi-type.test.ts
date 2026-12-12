import { describe, expect, it } from 'vitest';
import type { IRelationship } from '../../../../src/core/relationships/IRelationship';
import { RelationshipGraph } from '../../../../src/core/relationships/RelationshipGraph';
import { ActionIdFactory } from '../../../../src/core/simulation/IAction';
import type { RelationType } from '../../../../src/simulations/debate/services/RelationshipBuilder';
import type { DecisionRelationshipType } from '../../../../src/simulations/decision/value-objects/DecisionRelationshipType';
import { expectErr, expectOk } from '../../../helpers/result-assertions';

const first = expectOk(ActionIdFactory.fromHash('a'.repeat(64)));
const second = expectOk(ActionIdFactory.fromHash('b'.repeat(64)));
const third = expectOk(ActionIdFactory.fromHash('c'.repeat(64)));
const branch = expectOk(ActionIdFactory.fromHash('d'.repeat(64)));

describe.each([
  {
    name: 'debate',
    relationships: [
      { fromId: first, toIds: [second], type: 'rebuts' },
      { fromId: second, toIds: [third], type: 'supports' },
    ] satisfies IRelationship<RelationType>[],
    backEdge: {
      fromId: third,
      toIds: [first],
      type: 'elaborates',
    } satisfies IRelationship<RelationType>,
  },
  {
    name: 'decision',
    relationships: [
      { fromId: first, toIds: [branch, second], type: 'depends_on' },
      { fromId: second, toIds: [third], type: 'supersedes' },
    ] satisfies IRelationship<DecisionRelationshipType>[],
    backEdge: {
      fromId: third,
      toIds: [first],
      type: 'depends_on',
    } satisfies IRelationship<DecisionRelationshipType>,
  },
])('RelationshipGraph for $name', ({ relationships, backEdge }) => {
  const graph = new RelationshipGraph();
  type GraphRelationType = RelationType | DecisionRelationshipType;

  it('finds the edge that targets an action', () => {
    expect(
      graph.findTargeting<GraphRelationType>(second, relationships)
    ).toEqual([relationships[0]]);
    expect(
      graph.findTargeting<GraphRelationType>(first, relationships)
    ).toEqual([]);
  });

  it('rejects a chain only when an edge closes the cycle', () => {
    expectOk(graph.detectCycles<GraphRelationType>(relationships));
    const error = expectErr(
      graph.detectCycles<GraphRelationType>([...relationships, backEdge])
    );
    expect(error.message).toContain('Circular reference');
  });
});
