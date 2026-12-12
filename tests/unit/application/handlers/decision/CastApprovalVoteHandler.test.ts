import { describe, expect, it } from 'vitest';
import { parseCastApprovalVoteCommand } from '../../../../../src/application/commands/decision/CastApprovalVoteCommand';
import { CastApprovalVoteHandler } from '../../../../../src/application/handlers/decision';
import { AgentIdGenerator } from '../../../../../src/core/value-objects/AgentId';
import { SimulationIdGenerator } from '../../../../../src/core/value-objects/SimulationId';
import {
  BusinessRuleError,
  NotFoundError,
  StorageError,
  ValidationError,
} from '../../../../../src/shared/errors';
import { err, ok } from '../../../../../src/shared/result';
import {
  DecisionSimulation,
  DecisionStatus,
  MAX_DECISION_PROPOSALS,
  Objection,
  ObjectionSeverity,
  type Proposal,
  type ProposalId,
} from '../../../../../src/simulations/decision';
import {
  createDecisionRecordRepositoryFake,
  createDecisionWriteHandlerFakes,
  DECISION_TEST_TIME,
} from '../../../../helpers/decision-handler-fakes';
import { expectErr, expectOk } from '../../../../helpers/result-assertions';

function setup() {
  const fakes = createDecisionWriteHandlerFakes(1);
  const first = fakes.proposal('Plant trees');
  const second = fakes.proposal('Build a path');
  const evaluating = expectOk(
    expectOk(fakes.decision.recordProposal(first)).recordProposal(second)
  );
  fakes.decisionRepo.getActive.mockResolvedValue(ok(evaluating));
  const command = {
    agentId: fakes.agent.id,
    proposalRefs: [first.id.slice(0, 7), second.id],
  };
  const proposalRepo = createDecisionRecordRepositoryFake<
    ProposalId,
    Proposal
  >();
  proposalRepo.findByIds.mockResolvedValue(
    ok(
      new Map([
        [first.id, first],
        [second.id, second],
      ])
    )
  );
  const handler = new CastApprovalVoteHandler(
    fakes.agentRepo,
    fakes.decisionRepo,
    proposalRepo,
    fakes.timestampService,
    fakes.eventBus,
    fakes.logger
  );
  return { ...fakes, evaluating, first, second, command, handler };
}

function expectNoWrite({ decisionRepo, eventBus }: ReturnType<typeof setup>) {
  expect(decisionRepo.save).not.toHaveBeenCalled();
  expect(eventBus.publish).not.toHaveBeenCalled();
}

describe('CastApprovalVoteHandler', () => {
  it.each([false, true])(
    'saves and publishes a ballot with voting already open: %s',
    async (alreadyVoting) => {
      const {
        evaluating,
        first,
        second,
        command,
        handler,
        decisionRepo,
        eventBus,
      } = setup();
      if (alreadyVoting) {
        decisionRepo.getActive.mockResolvedValue(
          ok(expectOk(evaluating.transitionToVoting()))
        );
      }

      const { agentId } = command;
      const proposalIds = [first.id, second.id];
      expect(expectOk(await handler.handle(command))).toEqual({
        simulationId: evaluating.id,
        proposalIds,
        proposalTitles: [first.title, second.title],
      });
      expect(decisionRepo.save).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({
          status: DecisionStatus.VOTING,
          ballots: [{ agentId, proposalIds, timestamp: DECISION_TEST_TIME }],
        })
      );
      expect(decisionRepo.save).toHaveBeenCalledBefore(eventBus.publish);
      expect(eventBus.publish).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({
          eventType: 'DecisionApprovalVoteCast',
          aggregateId: evaluating.id,
          data: { agentId },
        })
      );
    }
  );

  it('uses the ballot that the caller submitted before the agent lookup', async () => {
    const { handler, command, first, second } = setup();
    const pending = handler.handle(command);
    command.proposalRefs.pop();
    expect(expectOk(await pending).proposalIds).toEqual([first.id, second.id]);
  });

  it('rejects unreadable ballot fields and invalid voter IDs', () => {
    const { command } = setup();
    const closed = Proxy.revocable(command.proposalRefs, {});
    closed.revoke();
    for (const input of [
      { ...command, proposalRefs: closed.proxy },
      null,
      {},
      { ...command, agentId: 'invalid' },
      { ...command, proposalRefs: command.proposalRefs[0] },
    ]) {
      expect(expectErr(parseCastApprovalVoteCommand(input))).toBeInstanceOf(
        ValidationError
      );
    }
  });

  it.each([
    { caseName: 'no references', refs: () => [], error: ValidationError },
    {
      caseName: 'a missing list entry',
      refs: () => new Array<string>(1),
      error: ValidationError,
    },
    {
      caseName: 'too many references',
      refs: ({ first }: ReturnType<typeof setup>) =>
        Array<string>(MAX_DECISION_PROPOSALS + 1).fill(first.id),
      error: ValidationError,
    },
    {
      caseName: 'a short reference',
      refs: () => ['abcdef'],
      error: ValidationError,
    },
    {
      caseName: 'a non-hex reference',
      refs: () => ['abcdefg'],
      error: ValidationError,
    },
    {
      caseName: 'an unlisted proposal',
      refs: ({ proposal }: ReturnType<typeof setup>) => [
        proposal('Add a pond').id,
      ],
      error: NotFoundError,
    },
    {
      caseName: 'two references to the same proposal',
      refs: ({ first }: ReturnType<typeof setup>) => [
        first.id,
        first.id.slice(0, 7),
      ],
      error: ValidationError,
    },
  ])('does not save or publish with $caseName', async ({ refs, error }) => {
    const fixture = setup();
    const { handler, command } = fixture;

    expect(
      expectErr(
        await handler.handle({ ...command, proposalRefs: refs(fixture) })
      )
    ).toBeInstanceOf(error);
    expectNoWrite(fixture);
  });

  it.each([
    'gathering',
    'abandoned',
    'blocked',
    'non-participant',
    'second ballot',
  ])('does not save or publish for %s', async (scenario) => {
    const fixture = setup();
    const { evaluating, first, command, handler, decisionRepo, cryptoService } =
      fixture;
    let active = evaluating;
    let agentId = command.agentId;
    switch (scenario) {
      case 'gathering':
        active = fixture.decision;
        break;
      case 'abandoned':
        active = expectOk(evaluating.abandon());
        break;
      case 'blocked':
        active = expectOk(
          evaluating.recordObjection(
            expectOk(
              Objection.create(
                {
                  simulationId: evaluating.id,
                  targetProposalId: first.id,
                  agentId,
                  timestamp: first.timestamp,
                  severity: ObjectionSeverity.BLOCKING,
                  textContent: 'Check the cost.',
                },
                cryptoService
              )
            )
          )
        );
        break;
      case 'non-participant':
        agentId = AgentIdGenerator.generate(cryptoService);
        break;
      case 'second ballot':
        active = expectOk(
          expectOk(evaluating.transitionToVoting()).recordBallot({
            agentId,
            proposalIds: [first.id],
            timestamp: DECISION_TEST_TIME,
          })
        );
        break;
    }
    decisionRepo.getActive.mockResolvedValue(ok(active));

    const failure = expectErr(await handler.handle({ ...command, agentId }));

    expect(failure).toBeInstanceOf(BusinessRuleError);
    if (scenario === 'blocked')
      expect(failure.message).toBe('Resolve blocking objections before voting');
    if (scenario === 'second ballot')
      expect(failure.message).toBe('Agent has already voted');
    expectNoWrite(fixture);
  });

  it('does not record a ballot if a listed proposal belongs to another decision', async () => {
    const fixture = setup();
    const { evaluating, handler, command, decisionRepo } = fixture;
    const id = expectOk(SimulationIdGenerator.fromHash('a'.repeat(64)));
    const other = expectOk(
      DecisionSimulation.reconstitute({ ...evaluating, id })
    );
    decisionRepo.getActive.mockResolvedValue(ok(other));

    const result = await handler.handle(command);
    expect(expectErr(result)).toBeInstanceOf(StorageError);
    expectNoWrite(fixture);
  });

  it('rejects an unknown agent before it loads the decision', async () => {
    const fixture = setup();
    const { handler, command, agentRepo, decisionRepo } = fixture;
    const failure = new NotFoundError('Agent', command.agentId);
    agentRepo.findById.mockResolvedValue(err(failure));

    expect(expectErr(await handler.handle(command))).toBe(failure);
    expect(decisionRepo.getActive).not.toHaveBeenCalled();
    expectNoWrite(fixture);
  });

  it('does not publish if the save fails', async () => {
    const { handler, command, decisionRepo, eventBus } = setup();
    const failure = new StorageError('Cannot save decision', 'save');
    decisionRepo.save.mockResolvedValue(err(failure));

    expect(expectErr(await handler.handle(command))).toBe(failure);
    expect(eventBus.publish).not.toHaveBeenCalled();
  });
});
