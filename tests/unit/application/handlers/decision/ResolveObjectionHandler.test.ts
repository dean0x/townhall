import { describe, expect, it } from 'vitest';
import { ResolveObjectionHandler } from '../../../../../src/application/handlers/decision';
import { Agent } from '../../../../../src/core/entities/Agent';
import { SimulationTypeFactory } from '../../../../../src/core/simulation/SimulationType';
import { AgentIdGenerator } from '../../../../../src/core/value-objects/AgentId';
import {
  BusinessRuleError,
  NotFoundError,
  SimulationTypeMismatchError,
  StorageError,
  ValidationError,
} from '../../../../../src/shared/errors';
import { err, ok } from '../../../../../src/shared/result';
import {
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
  const proposal = fakes.proposal('Plant trees');
  const withProposal = expectOk(fakes.decision.recordProposal(proposal));
  const objection = expectOk(
    Objection.create(
      {
        simulationId: withProposal.id,
        agentId: fakes.agent.id,
        timestamp: proposal.timestamp,
        targetProposalId: proposal.id,
        severity: ObjectionSeverity.CONCERN,
        textContent: 'Check the cost.',
      },
      fakes.cryptoService
    )
  );
  const active = expectOk(withProposal.recordObjection(objection));
  fakes.decisionRepo.getActive.mockResolvedValue(ok(active));
  const handler = new ResolveObjectionHandler(
    fakes.agentRepo,
    fakes.decisionRepo,
    fakes.timestampService,
    fakes.eventBus,
    fakes.logger
  );
  const command = {
    agentId: fakes.agent.id,
    objectionRef: objection.id.slice(0, 7),
    note: '  The cost is within budget.  ',
  };
  return { ...fakes, withProposal, objection, active, handler, command };
}

describe('ResolveObjectionHandler', () => {
  it('saves the resolution from the author before it publishes the event', async () => {
    const { handler, command, active, objection, decisionRepo, eventBus } =
      setup();

    const result = expectOk(await handler.handle(command));

    const { id: objectionId } = objection;
    expect(result).toEqual({ simulationId: active.id, objectionId });
    expect(decisionRepo.save).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        resolutions: [
          {
            objectionId,
            agentId: command.agentId,
            note: 'The cost is within budget.',
            timestamp: DECISION_TEST_TIME,
          },
        ],
      })
    );
    expect(active.resolutions).toEqual([]);
    expect(decisionRepo.save).toHaveBeenCalledBefore(eventBus.publish);
    expect(eventBus.publish).toHaveBeenCalledExactlyOnceWith({
      eventId: `${objectionId}:DecisionObjectionResolved`,
      eventType: 'DecisionObjectionResolved',
      aggregateId: active.id,
      timestamp: DECISION_TEST_TIME,
      data: { objectionId, agentId: command.agentId },
    });
  });

  it('rejects a resolution from an agent who did not raise the objection', async () => {
    const {
      handler,
      command,
      agent,
      cryptoService,
      agentRepo,
      decisionRepo,
      eventBus,
    } = setup();
    const otherAgent = expectOk(
      Agent.create({
        ...agent,
        id: AgentIdGenerator.generate(cryptoService),
        name: 'Other agent',
      })
    );
    agentRepo.findById.mockResolvedValueOnce(ok(otherAgent));

    const failure = expectErr(
      await handler.handle({ ...command, agentId: otherAgent.id })
    );

    expect(failure).toBeInstanceOf(BusinessRuleError);
    expect(failure.message).toBe('Only the objection author can resolve it');
    expect(agentRepo.findById).toHaveBeenCalledExactlyOnceWith(otherAgent.id);
    expect(decisionRepo.save).not.toHaveBeenCalled();
    expect(eventBus.publish).not.toHaveBeenCalled();
  });

  it('returns the missing agent error before it loads the active decision', async () => {
    const {
      handler,
      command,
      agentRepo,
      cryptoService,
      decisionRepo,
      eventBus,
    } = setup();
    const agentId = AgentIdGenerator.generate(cryptoService);
    const failure = new NotFoundError('Agent', agentId);
    agentRepo.findById.mockResolvedValueOnce(err(failure));

    expect(expectErr(await handler.handle({ ...command, agentId }))).toBe(
      failure
    );
    expect(agentRepo.findById).toHaveBeenCalledExactlyOnceWith(agentId);
    expect(decisionRepo.getActive).not.toHaveBeenCalled();
    expect(decisionRepo.save).not.toHaveBeenCalled();
    expect(eventBus.publish).not.toHaveBeenCalled();
  });

  it('rejects a resolution without an agent ID and does not save or publish', async () => {
    const { handler, command, decisionRepo, eventBus } = setup();
    Reflect.deleteProperty(command, 'agentId');

    const result = await handler.handle(command);

    expect(result.isErr()).toBe(true);
    expect(decisionRepo.save).not.toHaveBeenCalled();
    expect(eventBus.publish).not.toHaveBeenCalled();
  });

  it('returns the simulation type error for an active debate', async () => {
    const { handler, command, decisionRepo, eventBus } = setup();
    const failure = new SimulationTypeMismatchError(
      SimulationTypeFactory.DECISION,
      SimulationTypeFactory.DEBATE
    );
    decisionRepo.getActive.mockResolvedValueOnce(err(failure));

    expect(expectErr(await handler.handle(command))).toBe(failure);
    expect(decisionRepo.save).not.toHaveBeenCalled();
    expect(eventBus.publish).not.toHaveBeenCalled();
  });

  it('rejects a resolution in voting before it resolves the objection reference', async () => {
    const { handler, command, active, decisionRepo, eventBus } = setup();
    const voting = expectOk(active.transitionToVoting());
    decisionRepo.getActive.mockResolvedValueOnce(ok(voting));

    expect(
      expectErr(await handler.handle({ ...command, objectionRef: '' }))
    ).toBeInstanceOf(BusinessRuleError);
    expect(decisionRepo.save).not.toHaveBeenCalled();
    expect(eventBus.publish).not.toHaveBeenCalled();
  });

  it.each(['123456', '123456g'])(
    'rejects the invalid objection reference %s',
    async (objectionRef) => {
      const { handler, command, decisionRepo, eventBus } = setup();

      expect(
        expectErr(await handler.handle({ ...command, objectionRef }))
      ).toBeInstanceOf(ValidationError);
      expect(decisionRepo.save).not.toHaveBeenCalled();
      expect(eventBus.publish).not.toHaveBeenCalled();
    }
  );

  it('rejects a full objection ID that the active decision does not list', async () => {
    const {
      handler,
      command,
      objection,
      withProposal,
      decisionRepo,
      eventBus,
    } = setup();
    decisionRepo.getActive.mockResolvedValueOnce(ok(withProposal));

    expect(
      expectErr(
        await handler.handle({ ...command, objectionRef: objection.id })
      )
    ).toBeInstanceOf(NotFoundError);
    expect(decisionRepo.save).not.toHaveBeenCalled();
    expect(eventBus.publish).not.toHaveBeenCalled();
  });

  it('returns the aggregate save error without an event', async () => {
    const { handler, command, decisionRepo, eventBus } = setup();
    const failure = new StorageError('Cannot save decision', 'save');
    decisionRepo.save.mockResolvedValueOnce(err(failure));

    expect(expectErr(await handler.handle(command))).toBe(failure);
    expect(eventBus.publish).not.toHaveBeenCalled();
  });

  it('keeps the saved resolution and returns success if publication fails', async () => {
    const { handler, command, decisionRepo, eventBus, logger } = setup();
    eventBus.publish.mockRejectedValueOnce(new Error('Bus unavailable'));

    const { simulationId, objectionId } = expectOk(
      await handler.handle(command)
    );

    expect(decisionRepo.save).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        resolutions: [expect.objectContaining({ objectionId })],
      })
    );
    expect(logger.warn).toHaveBeenCalledExactlyOnceWith(
      'Could not publish decision event',
      {
        eventType: 'DecisionObjectionResolved',
        aggregateId: simulationId,
      }
    );
  });
});
