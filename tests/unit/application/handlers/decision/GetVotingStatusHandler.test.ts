import { describe, expect, it } from 'vitest';
import { GetVotingStatusHandler } from '../../../../../src/application/handlers/decision/GetVotingStatusHandler';
import { StorageError } from '../../../../../src/shared/errors';
import { err, ok } from '../../../../../src/shared/result';
import { DecisionStatus } from '../../../../../src/simulations/decision';
import { createDecisionQueryFakes } from '../../../../helpers/decision-handler-fakes';
import { expectErr, expectOk } from '../../../../helpers/result-assertions';

describe('GetVotingStatusHandler', () => {
  it('returns one vote for a ballot that approves two proposals', async () => {
    const { decisionRepo, evaluating, first, second } =
      createDecisionQueryFakes();
    const voted = expectOk(
      expectOk(evaluating.transitionToVoting()).recordBallot({
        agentId: first.agentId,
        proposalIds: [first.id, second.id],
        timestamp: first.timestamp,
      })
    );
    decisionRepo.getActive.mockResolvedValue(ok(voted));

    const result = await new GetVotingStatusHandler(decisionRepo).handle({});

    expect(expectOk(result)).toEqual({
      simulationId: voted.id,
      status: DecisionStatus.VOTING,
      totalVotes: 1,
      participantCount: 2,
      participationRate: 0.5,
      winningProposalId: null,
    });
    expect(decisionRepo.getActive).toHaveBeenCalledExactlyOnceWith();
  });

  it('returns a zero participation rate when there are no participants', async () => {
    const { decisionRepo, decision } = createDecisionQueryFakes();
    decisionRepo.findById.mockResolvedValue(ok(decision));

    const result = await new GetVotingStatusHandler(decisionRepo).handle({
      simulationId: decision.id,
    });

    expect(expectOk(result).participationRate).toBe(0);
  });

  it('returns the decision lookup error', async () => {
    const { decisionRepo } = createDecisionQueryFakes();
    const failure = new StorageError('Cannot read decision', 'getActive');
    decisionRepo.getActive.mockResolvedValue(err(failure));

    expect(
      expectErr(await new GetVotingStatusHandler(decisionRepo).handle({}))
    ).toBe(failure);
  });
});
