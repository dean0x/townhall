import { describe, expect, it } from 'vitest';
import { CastApprovalVoteHandler } from '../../../../../src/application/handlers/decision';
import { AgentIdGenerator } from '../../../../../src/core/value-objects/AgentId';
import {
  BusinessRuleError,
  NotFoundError,
  StorageError,
  ValidationError,
} from '../../../../../src/shared/errors';
import { err, ok } from '../../../../../src/shared/result';
import {
  DecisionStatus,
  Objection,
  ObjectionSeverity,
} from '../../../../../src/simulations/decision';
import {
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
  const handler = new CastApprovalVoteHandler(
    fakes.agentRepo,
    fakes.decisionRepo,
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

  it.each([
    { caseName: 'no references', refs: () => [], error: ValidationError },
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
    const { handler, command, evaluating } = fixture;

    expect(
      expectErr(
        await handler.handle({ ...command, proposalRefs: refs(fixture) })
      )
    ).toBeInstanceOf(error);
    expect(evaluating.status).toBe(DecisionStatus.EVALUATING);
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
    if (scenario === 'second ballot')
      expect(failure.message).toBe('Agent has already voted');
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
