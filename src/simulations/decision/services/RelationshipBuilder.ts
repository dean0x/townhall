import type {
  IRelationship,
  IRelationshipValidator,
  RelationshipGraph,
} from '../../../core/relationships';
import { ActionIdFactory } from '../../../core/simulation/IAction';
import {
  type BusinessRuleError,
  ValidationError,
} from '../../../shared/errors';
import {
  combineResults,
  err,
  ok,
  propagateError,
  type Result,
} from '../../../shared/result';
import {
  MAX_DECISION_EVALUATIONS,
  MAX_DECISION_OBJECTIONS,
  MAX_DECISION_PROPOSALS,
} from '../DecisionSimulationConfig';
import type { DecisionRelationshipType } from '../value-objects/DecisionRelationshipType';
import {
  type EvaluationId,
  EvaluationIdGenerator,
} from '../value-objects/EvaluationId';
import {
  type ObjectionId,
  ObjectionIdGenerator,
} from '../value-objects/ObjectionId';
import {
  type ProposalId,
  ProposalIdGenerator,
} from '../value-objects/ProposalId';
import type { DecisionActionRef } from './RelationshipValidator';

type DecisionRelationship = IRelationship<DecisionRelationshipType>;

interface RelatedEntities {
  readonly evaluations: readonly EvaluationId[];
  readonly objections: readonly ObjectionId[];
  readonly supersededBy: ProposalId | null;
}

// The cap adds the evaluation and objection limits to twice the number of ordered proposal pairs.
const MAX_RELATIONSHIPS =
  MAX_DECISION_EVALUATIONS +
  MAX_DECISION_OBJECTIONS +
  2 * MAX_DECISION_PROPOSALS * (MAX_DECISION_PROPOSALS - 1);

/**
 * Build and query relationship edges for one decision.
 * @example
 * const builder = new DecisionRelationshipBuilder(graph, validator);
 * const result = builder.createRelationship(evaluation, proposal, 'evaluates', edges);
 */
export class DecisionRelationshipBuilder {
  constructor(
    private readonly graph: Pick<
      RelationshipGraph,
      'detectCycles' | 'findTargeting'
    >,
    private readonly validator: IRelationshipValidator<
      DecisionActionRef,
      DecisionActionRef,
      DecisionRelationshipType
    >
  ) {}

  /** Pass all edges in the decision so the builder can check its size and supersession cycles. */
  public createRelationship(
    source: DecisionActionRef,
    target: DecisionActionRef,
    type: DecisionRelationshipType,
    relationships: readonly DecisionRelationship[]
  ): Result<DecisionRelationship, ValidationError | BusinessRuleError> {
    return checkRelationshipLimits(relationships, MAX_RELATIONSHIPS - 1)
      .andThen(() => this.validator.validate(source, [target], type))
      .andThen(() => ActionIdFactory.fromHash(source.id))
      .andThen((fromId) =>
        ActionIdFactory.fromHash(target.id).map((toId) =>
          Object.freeze({ fromId, toIds: Object.freeze([toId]), type })
        )
      )
      .andThen((edge) => {
        if (type !== 'supersedes') return ok(edge);
        const supersessions = relationships.filter(
          (item) => item.type === 'supersedes'
        );
        return this.graph
          .detectCycles([...supersessions, edge], MAX_DECISION_PROPOSALS)
          .map(() => edge);
      });
  }

  /** Find incoming edges for a proposal in the given decision graph. */
  public findTargeting(
    proposalId: ProposalId,
    relationships: readonly DecisionRelationship[]
  ): Result<readonly DecisionRelationship[], ValidationError> {
    return checkRelationshipLimits(relationships, MAX_RELATIONSHIPS)
      .andThen(() => ActionIdFactory.fromHash(proposalId))
      .map((id) => Object.freeze(this.graph.findTargeting(id, relationships)));
  }

  /** List incoming actions. If several proposals supersede this one, return the first. */
  public getRelatedEntities(
    proposalId: ProposalId,
    relationships: readonly DecisionRelationship[]
  ): Result<RelatedEntities, ValidationError> {
    const incoming = this.findTargeting(proposalId, relationships);
    if (incoming.isErr()) return propagateError(incoming);
    const evaluations = combineResults(
      incoming.value
        .filter(({ type }) => type === 'evaluates')
        .map(({ fromId }) => EvaluationIdGenerator.fromHash(fromId))
    );
    if (evaluations.isErr()) return propagateError(evaluations);
    const objections = combineResults(
      incoming.value
        .filter(({ type }) => type === 'objects_to')
        .map(({ fromId }) => ObjectionIdGenerator.fromHash(fromId))
    );
    if (objections.isErr()) return propagateError(objections);
    const supersession = incoming.value.find(
      ({ type }) => type === 'supersedes'
    );
    const supersededBy =
      supersession === undefined
        ? ok(null)
        : ProposalIdGenerator.fromHash(supersession.fromId);

    return supersededBy.map((supersedingId) =>
      Object.freeze({
        evaluations: Object.freeze(evaluations.value),
        objections: Object.freeze(objections.value),
        supersededBy: supersedingId,
      })
    );
  }
}

function checkRelationshipLimits(
  relationships: readonly DecisionRelationship[],
  limit: number
): Result<void, ValidationError> {
  if (relationships.length > limit) {
    return err(
      new ValidationError(
        `Decision can have at most ${MAX_RELATIONSHIPS} relationships`,
        'relationships'
      )
    );
  }

  let targetCount = 0;
  const exceedsTargetLimit = relationships.some(({ toIds }) => {
    targetCount += toIds.length;
    return targetCount > limit;
  });

  if (exceedsTargetLimit) {
    return err(
      new ValidationError(
        `Decision can have at most ${MAX_RELATIONSHIPS} relationship targets`,
        'relationships'
      )
    );
  }
  return ok(undefined);
}
