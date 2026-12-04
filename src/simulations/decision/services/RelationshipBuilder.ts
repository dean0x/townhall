import type {
  IRelationship,
  RelationshipGraph,
} from '../../../core/relationships';
import { ActionIdFactory } from '../../../core/simulation/IAction';
import {
  type BusinessRuleError,
  ValidationError,
} from '../../../shared/errors';
import { combineResults, err, ok, type Result } from '../../../shared/result';
import {
  MAX_DECISION_EVALUATIONS,
  MAX_DECISION_OBJECTIONS,
  MAX_DECISION_PROPOSALS,
} from '../DecisionSimulationConfig';
import { EVALUATION_ACTION_TYPE } from '../entities/Evaluation';
import { OBJECTION_ACTION_TYPE } from '../entities/Objection';
import { PROPOSAL_ACTION_TYPE } from '../entities/Proposal';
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
import type {
  DecisionActionRef,
  DecisionRelationshipValidator,
} from './RelationshipValidator';

type DecisionRelationship = IRelationship<DecisionRelationshipType>;

interface RelatedEntities {
  readonly evaluations: readonly EvaluationId[];
  readonly objections: readonly ObjectionId[];
  readonly supersededBy: ProposalId | null;
}

const sourceTypes = {
  evaluates: EVALUATION_ACTION_TYPE,
  objects_to: OBJECTION_ACTION_TYPE,
  supersedes: PROPOSAL_ACTION_TYPE,
  depends_on: PROPOSAL_ACTION_TYPE,
} satisfies Record<DecisionRelationshipType, string>;

// Each proposal pair can have one edge of each proposal relationship type.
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
    private readonly validator: Pick<DecisionRelationshipValidator, 'validate'>
  ) {}

  /** Pass all existing edges in the decision when you add a supersession. */
  public createRelationship(
    source: DecisionActionRef,
    target: DecisionActionRef,
    type: DecisionRelationshipType,
    relationships: readonly DecisionRelationship[]
  ): Result<DecisionRelationship, ValidationError | BusinessRuleError> {
    if (sourceTypes[type] !== source.actionType) {
      return err(
        new ValidationError(
          `${type} requires a ${sourceTypes[type]} source`,
          'source'
        )
      );
    }

    return this.validator
      .validate(source, [target], type)
      .andThen(() => ActionIdFactory.fromHash(source.id))
      .andThen((fromId) =>
        ActionIdFactory.fromHash(target.id).map((toId) =>
          Object.freeze({ fromId, toIds: Object.freeze([toId]), type })
        )
      )
      .andThen((edge) => {
        if (type !== 'supersedes') return ok(edge);
        if (relationships.length >= MAX_RELATIONSHIPS) {
          return err(
            new ValidationError(
              'Too many decision relationships',
              'relationships'
            )
          );
        }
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
    if (relationships.length > MAX_RELATIONSHIPS) {
      return err(
        new ValidationError('Too many decision relationships', 'relationships')
      );
    }
    return ActionIdFactory.fromHash(proposalId).map((id) =>
      Object.freeze(this.graph.findTargeting(id, relationships))
    );
  }

  /** List incoming actions. If several proposals supersede this one, return the first. */
  public getRelatedEntities(
    proposalId: ProposalId,
    relationships: readonly DecisionRelationship[]
  ): Result<RelatedEntities, ValidationError> {
    return this.findTargeting(proposalId, relationships).andThen((incoming) => {
      const supersession = incoming.find(({ type }) => type === 'supersedes');
      const evaluations = combineResults(
        incoming
          .filter(({ type }) => type === 'evaluates')
          .map(({ fromId }) => EvaluationIdGenerator.fromHash(fromId))
      );
      const objections = combineResults(
        incoming
          .filter(({ type }) => type === 'objects_to')
          .map(({ fromId }) => ObjectionIdGenerator.fromHash(fromId))
      );
      const supersededBy =
        supersession === undefined
          ? ok(null)
          : ProposalIdGenerator.fromHash(supersession.fromId);

      return evaluations.andThen((evaluationIds) =>
        objections.andThen((objectionIds) =>
          supersededBy.map((supersedingId) =>
            Object.freeze({
              evaluations: Object.freeze(evaluationIds),
              objections: Object.freeze(objectionIds),
              supersededBy: supersedingId,
            })
          )
        )
      );
    });
  }
}
