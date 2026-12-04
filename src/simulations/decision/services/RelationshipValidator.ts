import type { IRelationshipValidator } from '../../../core/relationships';
import type { IAction } from '../../../core/simulation/IAction';
import { ValidationError } from '../../../shared/errors';
import { err, ok, type Result } from '../../../shared/result';
import { MAX_DECISION_PROPOSALS } from '../DecisionSimulationConfig';
import { PROPOSAL_ACTION_TYPE } from '../entities/Proposal';
import type { DecisionRelationshipType } from '../value-objects/DecisionRelationshipType';

/** Fields required to validate a relationship between decision actions. */
export type DecisionActionRef = Pick<
  IAction<string>,
  'id' | 'simulationId' | 'actionType'
>;

/** Check that targets are other proposals in the source action's simulation. */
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
    if (targets.length === 0 || targets.length > MAX_DECISION_PROPOSALS) {
      return err(
        new ValidationError(
          `${type} requires at least one target and at most ${MAX_DECISION_PROPOSALS} targets`,
          'targets'
        )
      );
    }

    for (const target of targets) {
      if (target.actionType !== PROPOSAL_ACTION_TYPE) {
        return err(new ValidationError('Targets must be proposals', 'targets'));
      }
      if (source.simulationId !== target.simulationId) {
        return err(
          new ValidationError(
            'Targets must be in the same simulation',
            'targets'
          )
        );
      }
      if (source.id === target.id) {
        return err(
          new ValidationError('A target cannot be the source action', 'targets')
        );
      }
    }

    return ok(undefined);
  }
}
