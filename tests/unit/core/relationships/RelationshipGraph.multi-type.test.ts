import { describe, expect, it } from 'vitest';
import type { IRelationship } from '../../../../src/core/relationships/IRelationship';
import { RelationshipGraph } from '../../../../src/core/relationships/RelationshipGraph';
import type { RelationType } from '../../../../src/simulations/debate/services/RelationshipBuilder';
import type { DecisionRelationshipType } from '../../../../src/simulations/decision/value-objects/DecisionRelationshipType';
import { expectErr, expectOk } from '../../../helpers/result-assertions';

describe.each([
  {
    name: 'debate',
    relationships: [
      { fromId: 'action-1', toIds: ['action-2'], type: 'rebuts' },
      { fromId: 'action-2', toIds: ['action-3'], type: 'supports' },
    ] satisfies IRelationship<RelationType>[],
    backEdge: {
      fromId: 'action-3',
      toIds: ['action-1'],
      type: 'elaborates',
    } satisfies IRelationship<RelationType>,
  },
  {
    name: 'decision',
    relationships: [
      {
        fromId: 'action-1',
        toIds: ['action-4', 'action-2'],
        type: 'depends_on',
      },
      { fromId: 'action-2', toIds: ['action-3'], type: 'supersedes' },
    ] satisfies IRelationship<DecisionRelationshipType>[],
    backEdge: {
      fromId: 'action-3',
      toIds: ['action-1'],
      type: 'depends_on',
    } satisfies IRelationship<DecisionRelationshipType>,
  },
])('RelationshipGraph for $name', ({ relationships, backEdge }) => {
  const graph = new RelationshipGraph();
  type GraphRelationType = RelationType | DecisionRelationshipType;

  it('finds the edge that targets an action', () => {
    expect(
      graph.findTargeting<GraphRelationType>('action-2', relationships)
    ).toEqual([relationships[0]]);
  });

  it('rejects a chain only when an edge closes the cycle', () => {
    expectOk(graph.detectCycles<GraphRelationType>(relationships));
    const error = expectErr(
      graph.detectCycles<GraphRelationType>([...relationships, backEdge])
    );
    expect(error.message).toContain('Circular reference');
  });
});
