import type { DecisionSimulation } from './DecisionSimulation';
import { DecisionStatus } from './value-objects/DecisionStatus';

export type DecisionPhase =
  | 'proposal_submission'
  | 'evaluation_period'
  | 'objection_resolution'
  | 'voting_period'
  | 'finalization';

/**
 * Derive the phase from the decision status and open blocking objections.
 * @example phaseOf(sim)
 */
export function phaseOf(
  sim: Pick<DecisionSimulation, 'status' | 'hasOpenBlockingObjections'>
): DecisionPhase | null {
  const { status } = sim;
  switch (status) {
    case DecisionStatus.GATHERING_PROPOSALS:
      return 'proposal_submission';
    case DecisionStatus.EVALUATING:
      return sim.hasOpenBlockingObjections()
        ? 'objection_resolution'
        : 'evaluation_period';
    case DecisionStatus.VOTING:
      return 'voting_period';
    case DecisionStatus.DECIDED:
      return 'finalization';
    case DecisionStatus.ABANDONED:
      return null;
    default: {
      const exhaustiveCheck: never = status;
      return exhaustiveCheck;
    }
  }
}
