import type { IRelationshipValidator } from '../../../core/relationships';
import type { IAction } from '../../../core/simulation/IAction';
import { ValidationError } from '../../../shared/errors';
import { err, ok, type Result } from '../../../shared/result';
import { MAX_DECISION_PROPOSALS } from '../DecisionSimulationConfig';
import { EVALUATION_ACTION_TYPE } from '../entities/Evaluation';
import { OBJECTION_ACTION_TYPE } from '../entities/Objection';
import { PROPOSAL_ACTION_TYPE } from '../entities/Proposal';
import type { DecisionRelationshipType } from '../value-objects/DecisionRelationshipType';

/** An evaluation or objection reference includes the proposal named by the action. */
export type DecisionActionRef = Pick<IAction<string>, 'id' | 'simulationId'> &
  (
    | { readonly actionType: typeof PROPOSAL_ACTION_TYPE }
    | {
        readonly actionType:
          | typeof EVALUATION_ACTION_TYPE
          | typeof OBJECTION_ACTION_TYPE;
        readonly targetProposalId: string;
      }
  );

const sourceTypes = {
  evaluates: EVALUATION_ACTION_TYPE,
  objects_to: OBJECTION_ACTION_TYPE,
  supersedes: PROPOSAL_ACTION_TYPE,
  depends_on: PROPOSAL_ACTION_TYPE,
} satisfies Record<DecisionRelationshipType, DecisionActionRef['actionType']>;

/** Check the source action and its target proposals within one decision. */
export class DecisionRelationshipValidator
  implements
    IRelationshipValidator<
      DecisionActionRef,
      DecisionActionRef,
      DecisionRelationshipType
    >
{
  public validate(
    source: DecisionActionRef,
    targets: readonly DecisionActionRef[],
    type: DecisionRelationshipType
  ): Result<void, ValidationError> {
    if (!Object.hasOwn(sourceTypes, type)) {
      return err(
        new ValidationError(`Unknown relationship type: ${type}`, 'source')
      );
    }
    if (source.actionType !== sourceTypes[type]) {
      return err(
        new ValidationError(
          `${type} requires a ${sourceTypes[type]} source`,
          'source'
        )
      );
    }
    if (targets.length === 0 || targets.length > MAX_DECISION_PROPOSALS) {
      return err(
        new ValidationError(
          `${type} requires at least one target and at most ${MAX_DECISION_PROPOSALS} targets`,
          'targets'
        )
      );
    }

    for (const target of targets) {
      const result = validateTarget(source, target);
      if (result.isErr()) return result;
    }

    if (
      source.actionType !== PROPOSAL_ACTION_TYPE &&
      (targets.length !== 1 || targets[0]?.id !== source.targetProposalId)
    ) {
      return err(
        new ValidationError(
          'The relationship must target the proposal named by the source action',
          'targets'
        )
      );
    }
    return ok(undefined);
  }
}

function validateTarget(
  source: DecisionActionRef,
  target: DecisionActionRef
): Result<void, ValidationError> {
  if (target.actionType !== PROPOSAL_ACTION_TYPE) {
    return err(new ValidationError('Targets must be proposals', 'targets'));
  }
  if (source.simulationId !== target.simulationId) {
    return err(
      new ValidationError('Targets must be in the same simulation', 'targets')
    );
  }
  if (source.id === target.id) {
    return err(
      new ValidationError('A target cannot be the source action', 'targets')
    );
  }
  return ok(undefined);
}
