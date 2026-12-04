import { describe, expect, it } from 'vitest';
import { GetProposalEvaluationsHandler } from '../../../../../src/application/handlers/decision/GetProposalEvaluationsHandler';
import { NotFoundError, StorageError } from '../../../../../src/shared/errors';
import { err, ok } from '../../../../../src/shared/result';
import {
  Evaluation,
  type EvaluationId,
  EvaluationSentiment,
  type Proposal,
} from '../../../../../src/simulations/decision';
import {
  createDecisionQueryFakes,
  createDecisionRecordRepositoryFake,
} from '../../../../helpers/decision-handler-fakes';
import { expectErr, expectOk } from '../../../../helpers/result-assertions';

function setup() {
  const { decisionRepo, evaluating, first, second, unlisted, cryptoService } =
    createDecisionQueryFakes();
  function evaluate(proposal: Proposal, textContent: string) {
    return expectOk(
      Evaluation.create(
        {
          simulationId: evaluating.id,
          agentId: proposal.agentId,
          targetProposalId: proposal.id,
          timestamp: proposal.timestamp,
          sentiment: EvaluationSentiment.SUPPORTIVE,
          textContent,
        },
        cryptoService
      )
    );
  }
  const firstEval = evaluate(first, 'This works well.');
  const secondEval = evaluate(second, 'This will help.');
  const unlistedEval = evaluate(first, 'Check the cost.');
  const assessed = expectOk(
    expectOk(evaluating.recordEvaluation(firstEval)).recordEvaluation(
      secondEval
    )
  );
  decisionRepo.getActive.mockResolvedValue(ok(assessed));
  const evaluationRepo = createDecisionRecordRepositoryFake<
    EvaluationId,
    Evaluation
  >();
  evaluationRepo.findByIds.mockResolvedValue(
    ok(
      new Map([
        [secondEval.id, secondEval],
        [unlistedEval.id, unlistedEval],
        [firstEval.id, firstEval],
      ])
    )
  );
  const handler = new GetProposalEvaluationsHandler(
    decisionRepo,
    evaluationRepo
  );
  return {
    handler,
    decisionRepo,
    evaluating,
    evaluationRepo,
    first,
    unlisted,
    firstEval,
    secondEval,
  };
}

describe('GetProposalEvaluationsHandler', () => {
  it.each([false, true])(
    'reads only listed evaluations in one batch with a proposal filter: %s',
    async (filter) => {
      const { handler, evaluationRepo, first, firstEval, secondEval } = setup();
      const query = filter ? { proposalRef: first.id.slice(0, 7) } : {};

      expect(expectOk(await handler.handle(query))).toEqual(
        filter ? [firstEval] : [firstEval, secondEval]
      );
      expect(evaluationRepo.findByIds).toHaveBeenCalledExactlyOnceWith([
        firstEval.id,
        secondEval.id,
      ]);
      expect(evaluationRepo.findById).not.toHaveBeenCalled();
    }
  );

  it('rejects an unlisted proposal before it reads evaluations', async () => {
    const { handler, evaluationRepo, unlisted } = setup();

    expect(
      expectErr(await handler.handle({ proposalRef: unlisted.id }))
    ).toBeInstanceOf(NotFoundError);
    expect(evaluationRepo.findByIds).not.toHaveBeenCalled();
  });

  it('returns an empty list for a decision with no evaluations', async () => {
    const { handler, decisionRepo, evaluating, evaluationRepo } = setup();
    decisionRepo.getActive.mockResolvedValue(ok(evaluating));

    expect(expectOk(await handler.handle({}))).toEqual([]);
    expect(evaluationRepo.findByIds).not.toHaveBeenCalled();
  });

  it('returns the batch read error', async () => {
    const { handler, evaluationRepo } = setup();
    const failure = new StorageError('Cannot read evaluations', 'findByIds');
    evaluationRepo.findByIds.mockResolvedValue(err(failure));

    expect(expectErr(await handler.handle({}))).toBe(failure);
  });
});
