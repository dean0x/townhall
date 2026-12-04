import { describe, expect, it } from 'vitest';
import { GetDecisionHandler } from '../../../../../src/application/handlers/decision/GetDecisionHandler';
import { NotFoundError } from '../../../../../src/shared/errors';
import { err, ok } from '../../../../../src/shared/result';
import {
  DecisionStatus,
  Objection,
  ObjectionSeverity,
} from '../../../../../src/simulations/decision';
import { createDecisionQueryFakes } from '../../../../helpers/decision-handler-fakes';
import { expectErr, expectOk } from '../../../../helpers/result-assertions';

describe('GetDecisionHandler', () => {
  it('returns the derived phase for an open blocking objection', async () => {
    const { decisionRepo, evaluating, first, cryptoService } =
      createDecisionQueryFakes();
    const objection = expectOk(
      Objection.create(
        {
          simulationId: evaluating.id,
          targetProposalId: first.id,
          agentId: first.agentId,
          timestamp: first.timestamp,
          severity: ObjectionSeverity.BLOCKING,
          textContent: 'Check the cost.',
        },
        cryptoService
      )
    );
    const blocked = expectOk(evaluating.recordObjection(objection));
    decisionRepo.getActive.mockResolvedValue(ok(blocked));

    const result = await new GetDecisionHandler(decisionRepo).handle({});

    expect(expectOk(result)).toEqual({
      simulationId: blocked.id,
      topic: blocked.topic,
      createdAt: blocked.createdAt,
      status: DecisionStatus.EVALUATING,
      phase: 'objection_resolution',
      participantCount: 2,
      proposalCount: 2,
      evaluationCount: 0,
      openBlockingObjectionCount: 1,
      ballotCount: 0,
      winningProposalId: null,
    });
    expect(decisionRepo.getActive).toHaveBeenCalledExactlyOnceWith();
  });

  it('reads a decision by ID without an active lookup', async () => {
    const { decisionRepo, decision } = createDecisionQueryFakes();
    decisionRepo.findById.mockResolvedValue(ok(decision));

    const result = await new GetDecisionHandler(decisionRepo).handle({
      simulationId: decision.id,
    });

    expect(expectOk(result).phase).toBe('proposal_submission');
    expect(decisionRepo.findById).toHaveBeenCalledExactlyOnceWith(decision.id);
    expect(decisionRepo.getActive).not.toHaveBeenCalled();
  });

  it('returns the lookup error when no decision is active', async () => {
    const { decisionRepo } = createDecisionQueryFakes();
    const failure = new NotFoundError('Active decision', 'active');
    decisionRepo.getActive.mockResolvedValue(err(failure));

    expect(
      expectErr(await new GetDecisionHandler(decisionRepo).handle({}))
    ).toBe(failure);
  });
});
