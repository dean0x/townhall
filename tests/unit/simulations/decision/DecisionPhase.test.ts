import { describe, expect, it } from 'vitest';
import {
  type DecisionPhase,
  phaseOf,
} from '../../../../src/simulations/decision/DecisionPhase';
import { DecisionStatus } from '../../../../src/simulations/decision/value-objects/DecisionStatus';

const phases: ReadonlyArray<
  readonly [DecisionStatus, boolean, DecisionPhase | null]
> = [
  [DecisionStatus.GATHERING_PROPOSALS, true, 'proposal_submission'],
  [DecisionStatus.EVALUATING, false, 'evaluation_period'],
  [DecisionStatus.EVALUATING, true, 'objection_resolution'],
  [DecisionStatus.VOTING, false, 'voting_period'],
  [DecisionStatus.VOTING, true, 'voting_period'],
  [DecisionStatus.DECIDED, false, 'finalization'],
  [DecisionStatus.ABANDONED, false, null],
];

describe('phaseOf', () => {
  it.each(phases)(
    'derives the phase for %s with open blockers %s',
    (status, hasOpenBlockers, phase) => {
      const sim = Object.freeze({
        status,
        hasOpenBlockingObjections: () => hasOpenBlockers,
      });

      expect(phaseOf(sim)).toBe(phase);
    }
  );
});
