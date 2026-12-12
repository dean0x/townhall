import { assert, describe, expect, it, vi } from 'vitest';
import { FinalizeDecisionHandler } from '../../../../../src/application/handlers/decision';
import { AgentIdGenerator } from '../../../../../src/core/value-objects/AgentId';
import { SimulationIdGenerator } from '../../../../../src/core/value-objects/SimulationId';
import { GenericVoteCalculator } from '../../../../../src/core/voting';
import {
  BusinessRuleError,
  InternalError,
  StorageError,
} from '../../../../../src/shared/errors';
import { err, ok } from '../../../../../src/shared/result';
import {
  DecisionStatus,
  DecisionVoteCalculator,
  type DecisionVotingRules,
  Evaluation,
  type EvaluationId,
  EvaluationSentiment,
  type Proposal,
  type ProposalId,
} from '../../../../../src/simulations/decision';
import {
  createDecisionRecordRepositoryFake,
  createDecisionWriteHandlerFakes,
} from '../../../../helpers/decision-handler-fakes';
import { expectErr, expectOk } from '../../../../helpers/result-assertions';

function setup({
  rules,
  participants = 2,
  ballots = 1,
  split = false,
  evaluating = false,
}: {
  rules?: Partial<DecisionVotingRules>;
  participants?: number;
  ballots?: number;
  split?: boolean;
  evaluating?: boolean;
} = {}) {
  const fakes = createDecisionWriteHandlerFakes(2, rules);
  const { agent, cryptoService, decisionRepo } = fakes;
  const first = fakes.proposal('Plant trees');
  const second = fakes.proposal(
    'Build a path',
    AgentIdGenerator.generate(cryptoService)
  );
  const unlisted = fakes.proposal(
    'Add a pond',
    AgentIdGenerator.generate(cryptoService)
  );
  const proposals =
    participants === 3 ? [first, second, unlisted] : [first, second];
  const proposed = proposals.reduce(
    (sim, proposal) => expectOk(sim.recordProposal(proposal)),
    fakes.decision
  );
  const evaluation = expectOk(
    Evaluation.create(
      {
        simulationId: proposed.id,
        targetProposalId: second.id,
        agentId: agent.id,
        timestamp: second.timestamp,
        sentiment: EvaluationSentiment.SUPPORTIVE,
        textContent: 'This works well.',
      },
      cryptoService
    )
  );
  const assessed = expectOk(proposed.recordEvaluation(evaluation));
  const initial = evaluating
    ? assessed
    : expectOk(assessed.transitionToVoting());
  const active = proposals.slice(0, ballots).reduce(
    (sim, { agentId, timestamp }) =>
      expectOk(
        sim.recordBallot({
          agentId,
          timestamp,
          proposalIds: [
            split && agentId === second.agentId ? second.id : first.id,
          ],
        })
      ),
    initial
  );
  const proposalRepo = createDecisionRecordRepositoryFake<
    ProposalId,
    Proposal
  >();
  const evaluationRepo = createDecisionRecordRepositoryFake<
    EvaluationId,
    Evaluation
  >();
  proposalRepo.findByIds.mockResolvedValue(
    ok(
      new Map(
        [...proposals, unlisted].map((proposal) => [proposal.id, proposal])
      )
    )
  );
  evaluationRepo.findByIds.mockResolvedValue(
    ok(new Map([[evaluation.id, evaluation]]))
  );
  decisionRepo.getActive.mockResolvedValue(ok(active));
  const calculator = new DecisionVoteCalculator(new GenericVoteCalculator());
  const handler = new FinalizeDecisionHandler(
    fakes.agentRepo,
    decisionRepo,
    proposalRepo,
    evaluationRepo,
    calculator,
    fakes.timestampService,
    fakes.eventBus,
    fakes.logger
  );
  return {
    ...fakes,
    first,
    second,
    active,
    handler,
    calculator,
    unlisted,
    proposalRepo,
    evaluationRepo,
    evaluation,
    command: { agentId: agent.id },
  };
}

function expectNoFinalize({
  decisionRepo,
  eventBus,
}: ReturnType<typeof setup>) {
  expect(decisionRepo.save).not.toHaveBeenCalled();
  expect(decisionRepo.clearActive).not.toHaveBeenCalled();
  expect(eventBus.publish).not.toHaveBeenCalled();
}

describe('FinalizeDecisionHandler', () => {
  it('keeps the new decision active when HEAD changes during finalize', async () => {
    const { active, command, decisionRepo, handler } = setup();
    const next = expectOk(SimulationIdGenerator.fromHash('b'.repeat(64)));
    let head: string | undefined = active.id;
    decisionRepo.save.mockImplementation(async () => {
      head = next;
      return ok(active.id);
    });
    decisionRepo.clearActive.mockImplementation(async (expectedId) => {
      if (expectedId === undefined || expectedId === head) head = undefined;
      return ok(undefined);
    });

    expectOk(await handler.handle(command));
    expect(head).toBe(next);
  });

  it.each([
    { name: 'a winner at the minimum', rules: {}, winner: true },
    {
      name: 'no winner without unanimity',
      rules: { requireUnanimity: true },
      winner: false,
      ballots: 2,
      split: true,
    },
    {
      name: 'a unanimous winner with one missing ballot',
      rules: { requireUnanimity: true, allowAbstention: true },
      winner: true,
    },
  ])(
    'saves $name before it clears the active ref and publishes',
    async (scenario) => {
      const {
        active,
        first,
        handler,
        command,
        decisionRepo,
        eventBus,
        proposalRepo,
        evaluationRepo,
      } = setup(scenario);
      const winningProposalId = scenario.winner ? first.id : null;

      expect(expectOk(await handler.handle(command))).toEqual({
        simulationId: active.id,
        winningProposalId,
        ...(scenario.winner && {
          winnerTitle: first.title,
          approvalCount: 1,
          participantCount: active.participantIds.length,
        }),
      });
      expect(decisionRepo.save).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({
          id: active.id,
          status: DecisionStatus.DECIDED,
          winningProposalId,
          decidedBy: command.agentId,
        })
      );
      expect(proposalRepo.findByIds).toHaveBeenCalledExactlyOnceWith(
        active.proposalIds
      );
      expect(evaluationRepo.findByIds).not.toHaveBeenCalled();
      expect(decisionRepo.save).toHaveBeenCalledBefore(
        decisionRepo.clearActive
      );
      expect(decisionRepo.clearActive).toHaveBeenCalledExactlyOnceWith(
        active.id
      );
      expect(decisionRepo.clearActive).toHaveBeenCalledBefore(eventBus.publish);
      expect(eventBus.publish).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({
          eventType: 'DecisionFinalized',
          aggregateId: active.id,
          data: { winningProposalId, agentId: command.agentId },
        })
      );
    }
  );

  it.each([
    {
      name: 'one ballot from three participants',
      participants: 3,
      message: 'The vote has too few ballots to close',
    },
    {
      name: 'no ballots at a minimum of zero',
      ballots: 0,
      rules: { minimumParticipation: 0 },
      message: 'The vote has too few ballots to close',
    },
    {
      name: 'a missing ballot when abstention is not allowed',
      rules: { allowAbstention: false },
      message: 'Every participant must vote to close',
    },
    {
      name: 'a decision outside voting',
      evaluating: true,
      ballots: 0,
      message: 'Only a decision in voting can close',
    },
    {
      name: 'a non-participant',
      outsider: true,
      message: 'Only a participant can decide',
    },
  ])('rejects $name before it reads records', async (scenario) => {
    const fixture = setup(scenario);
    const { handler, command, cryptoService, proposalRepo } = fixture;
    const agentId = scenario.outsider
      ? AgentIdGenerator.generate(cryptoService)
      : command.agentId;

    const error = expectErr(await handler.handle({ agentId }));

    expect(error).toBeInstanceOf(BusinessRuleError);
    expect(error.message).toBe(scenario.message);
    expect(proposalRepo.findByIds).not.toHaveBeenCalled();
    expectNoFinalize(fixture);
  });

  it('returns the active lookup error without finalization', async () => {
    const fixture = setup();
    const { handler, command, decisionRepo } = fixture;
    const failure = new StorageError('Cannot read decision', 'getActive');
    decisionRepo.getActive.mockResolvedValue(err(failure));

    expect(expectErr(await handler.handle(command))).toBe(failure);
    expectNoFinalize(fixture);
  });

  it('uses only listed evaluations to break a tie', async () => {
    const fixture = setup({
      rules: { tieBreaker: 'most_evaluations' },
      ballots: 2,
      split: true,
    });
    const {
      active,
      first,
      second,
      handler,
      command,
      evaluationRepo,
      evaluation,
      cryptoService,
    } = fixture;
    const unlisted = ['Better access.', 'Lower cost.'].map((textContent) =>
      expectOk(
        Evaluation.create(
          { ...evaluation, targetProposalId: first.id, textContent },
          cryptoService
        )
      )
    );
    evaluationRepo.findByIds.mockResolvedValue(
      ok(
        new Map([evaluation, ...unlisted].map((record) => [record.id, record]))
      )
    );

    expect(expectOk(await handler.handle(command)).winningProposalId).toBe(
      second.id
    );
    expect(evaluationRepo.findByIds).toHaveBeenCalledExactlyOnceWith(
      active.evaluationIds
    );
    expect(evaluationRepo.findById).not.toHaveBeenCalled();
  });

  it.each(['proposals', 'evaluations'])(
    'does not finalize if listed %s are missing',
    async (kind) => {
      const fixture = setup({ rules: { tieBreaker: 'most_evaluations' } });
      const { handler, command, proposalRepo, evaluationRepo } = fixture;
      if (kind === 'proposals')
        proposalRepo.findByIds.mockResolvedValue(ok(new Map()));
      else evaluationRepo.findByIds.mockResolvedValue(ok(new Map()));

      expect(expectErr(await handler.handle(command))).toBeInstanceOf(
        StorageError
      );
      expectNoFinalize(fixture);
    }
  );

  it('does not finalize with a batch from a different decision', async () => {
    const fixture = setup();
    const { first, second, proposalRepo, handler, command } = fixture;
    const simulationId = expectOk(
      SimulationIdGenerator.fromHash('a'.repeat(64))
    );
    proposalRepo.findByIds.mockResolvedValue(
      ok(
        new Map([
          [first.id, { ...first, simulationId }],
          [second.id, second],
        ])
      )
    );

    expect(expectErr(await handler.handle(command))).toBeInstanceOf(
      StorageError
    );
    expectNoFinalize(fixture);
  });

  it.each(['unlisted winner', 'absent count'])(
    'does not finalize an incomplete tally: %s',
    async (scenario) => {
      const fixture = setup();
      const { handler, command, calculator, first, unlisted } = fixture;
      const proposalId = unlisted.id;
      vi.spyOn(calculator, 'calculateResults').mockReturnValueOnce({
        winningProposalId:
          scenario === 'unlisted winner' ? proposalId : first.id,
        proposalResults: [
          { proposalId, approvalCount: 1, approvalPercentage: 1 },
        ],
        totalVotes: 1,
        participationRate: 0.5,
      });

      const result = await handler.handle(command);
      expect(expectErr(result)).toBeInstanceOf(InternalError);
      expectNoFinalize(fixture);
    }
  );

  it('does not clear the active ref or publish if the save fails', async () => {
    const { handler, command, decisionRepo, eventBus } = setup();
    const failure = new StorageError('Cannot save decision', 'save');
    decisionRepo.save.mockResolvedValue(err(failure));

    expect(expectErr(await handler.handle(command))).toBe(failure);
    expect(decisionRepo.clearActive).not.toHaveBeenCalled();
    expect(eventBus.publish).not.toHaveBeenCalled();
  });

  it('rejects a second finalize after active reference cleanup fails', async () => {
    const { handler, command, decisionRepo, eventBus } = setup();
    decisionRepo.clearActive.mockResolvedValue(
      err(new StorageError('Cannot clear active ref', 'clearActive'))
    );

    expect(expectOk(await handler.handle(command)).warning).toBe(
      'Decision saved, but the active reference could not be cleared'
    );
    const saved = decisionRepo.save.mock.calls[0]?.[0];
    assert.isDefined(saved);
    decisionRepo.getActive.mockResolvedValue(ok(saved));

    const error = expectErr(await handler.handle(command));

    expect(error.message).toBe('Only a decision in voting can close');
    expect(decisionRepo.save).toHaveBeenCalledTimes(1);
    expect(decisionRepo.clearActive).toHaveBeenCalledTimes(1);
    expect(eventBus.publish).toHaveBeenCalledTimes(1);
  });

  it.each(['error result', 'rejected promise', 'logger failure'])(
    'returns a warning and publishes after a successful save: %s',
    async (scenario) => {
      const {
        active,
        first,
        handler,
        command,
        decisionRepo,
        eventBus,
        logger,
      } = setup();
      const failure = new StorageError(
        'Cannot clear active ref',
        'clearActive'
      );
      if (scenario === 'error result')
        decisionRepo.clearActive.mockResolvedValue(err(failure));
      else decisionRepo.clearActive.mockRejectedValue(failure);
      if (scenario === 'logger failure') {
        logger.warn.mockImplementation(() => {
          throw new Error('Cannot log warning');
        });
      }

      const result = expectOk(await handler.handle(command));

      expect(result).toEqual({
        simulationId: active.id,
        winningProposalId: first.id,
        winnerTitle: first.title,
        approvalCount: 1,
        participantCount: active.participantIds.length,
        warning: expect.any(String),
      });
      expect(decisionRepo.save).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ status: DecisionStatus.DECIDED })
      );
      expect(decisionRepo.save).toHaveBeenCalledBefore(
        decisionRepo.clearActive
      );
      expect(decisionRepo.clearActive).toHaveBeenCalledBefore(eventBus.publish);
      expect(eventBus.publish).toHaveBeenCalledTimes(1);
      expect(logger.warn).toHaveBeenCalledExactlyOnceWith(result.warning, {
        simulationId: active.id,
      });
    }
  );
});
