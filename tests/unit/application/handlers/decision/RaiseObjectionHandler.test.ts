import { describe, expect, it } from 'vitest';
import { RaiseObjectionHandler } from '../../../../../src/application/handlers/decision';
import { SimulationTypeFactory } from '../../../../../src/core/simulation/SimulationType';
import { AgentIdGenerator } from '../../../../../src/core/value-objects/AgentId';
import {
  BusinessRuleError,
  ConflictError,
  NotFoundError,
  SimulationTypeMismatchError,
  StorageError,
  ValidationError,
} from '../../../../../src/shared/errors';
import { err, ok } from '../../../../../src/shared/result';
import {
  DecisionSimulation,
  type Objection,
  type ObjectionId,
  ObjectionSeverity,
} from '../../../../../src/simulations/decision';
import {
  createDecisionRecordRepositoryFake,
  createDecisionWriteHandlerFakes,
  DECISION_TEST_TIME,
} from '../../../../helpers/decision-handler-fakes';
import { expectErr, expectOk } from '../../../../helpers/result-assertions';

function setup() {
  const fakes = createDecisionWriteHandlerFakes(1);
  const proposal = fakes.proposal('Plant trees');
  const active = expectOk(fakes.decision.recordProposal(proposal));
  fakes.decisionRepo.getActive.mockResolvedValue(ok(active));
  const objectionRepo = createDecisionRecordRepositoryFake<
    ObjectionId,
    Objection
  >();
  const handler = new RaiseObjectionHandler(
    fakes.agentRepo,
    fakes.decisionRepo,
    objectionRepo,
    fakes.cryptoService,
    fakes.timestampService,
    fakes.eventBus,
    fakes.logger
  );
  const command = {
    agentId: fakes.agent.id,
    proposalRef: proposal.id.slice(0, 7),
    severity: ObjectionSeverity.BLOCKING,
    textContent: '  The cost is too high.  ',
  };
  return { ...fakes, active, proposal, objectionRepo, handler, command };
}

describe('RaiseObjectionHandler', () => {
  it('saves the objection and the decision before it publishes the event', async () => {
    const {
      handler,
      command,
      active,
      proposal,
      objectionRepo,
      decisionRepo,
      eventBus,
    } = setup();

    const { simulationId, objectionId } = expectOk(
      await handler.handle(command)
    );

    expect(simulationId).toBe(active.id);
    expect(objectionRepo.save).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        id: objectionId,
        simulationId,
        targetProposalId: proposal.id,
        agentId: command.agentId,
        severity: command.severity,
        textContent: 'The cost is too high.',
      })
    );
    expect(decisionRepo.save).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        objections: [
          {
            objectionId,
            proposalId: proposal.id,
            agentId: command.agentId,
            severity: command.severity,
          },
        ],
      })
    );
    expect(active.objections).toEqual([]);
    expect(objectionRepo.save).toHaveBeenCalledBefore(decisionRepo.save);
    expect(decisionRepo.save).toHaveBeenCalledBefore(eventBus.publish);
    expect(eventBus.publish).toHaveBeenCalledExactlyOnceWith({
      eventId: `${objectionId}:DecisionObjectionRaised`,
      eventType: 'DecisionObjectionRaised',
      aggregateId: simulationId,
      timestamp: DECISION_TEST_TIME,
      data: { objectionId, agentId: command.agentId },
    });
  });

  it('returns the missing agent error before it loads the active decision', async () => {
    const {
      handler,
      command,
      agentRepo,
      decisionRepo,
      objectionRepo,
      eventBus,
      cryptoService,
    } = setup();
    const agentId = AgentIdGenerator.generate(cryptoService);
    const failure = new NotFoundError('Agent', agentId);
    agentRepo.findById.mockResolvedValueOnce(err(failure));

    expect(expectErr(await handler.handle({ ...command, agentId }))).toBe(
      failure
    );
    expect(agentRepo.findById).toHaveBeenCalledExactlyOnceWith(agentId);
    expect(decisionRepo.getActive).not.toHaveBeenCalled();
    expect(objectionRepo.save).not.toHaveBeenCalled();
    expect(decisionRepo.save).not.toHaveBeenCalled();
    expect(eventBus.publish).not.toHaveBeenCalled();
  });

  it('returns the simulation type error for an active debate', async () => {
    const { handler, command, decisionRepo, objectionRepo, eventBus } = setup();
    const failure = new SimulationTypeMismatchError(
      SimulationTypeFactory.DECISION,
      SimulationTypeFactory.DEBATE
    );
    decisionRepo.getActive.mockResolvedValueOnce(err(failure));

    expect(expectErr(await handler.handle(command))).toBe(failure);
    expect(objectionRepo.save).not.toHaveBeenCalled();
    expect(decisionRepo.save).not.toHaveBeenCalled();
    expect(eventBus.publish).not.toHaveBeenCalled();
  });

  it('rejects an objection in voting before it resolves the proposal reference', async () => {
    const { handler, command, active, decisionRepo, objectionRepo, eventBus } =
      setup();
    const voting = expectOk(active.transitionToVoting());
    decisionRepo.getActive.mockResolvedValueOnce(ok(voting));

    expect(
      expectErr(await handler.handle({ ...command, proposalRef: '' }))
    ).toBeInstanceOf(BusinessRuleError);
    expect(objectionRepo.save).not.toHaveBeenCalled();
    expect(decisionRepo.save).not.toHaveBeenCalled();
    expect(eventBus.publish).not.toHaveBeenCalled();
  });

  it.each([
    { proposalRef: '123456' },
    { proposalRef: '123456g' },
    { textContent: ' ' },
  ])('rejects invalid objection fields %j', async (fields) => {
    const { handler, command, decisionRepo, objectionRepo, eventBus } = setup();

    expect(
      expectErr(await handler.handle({ ...command, ...fields }))
    ).toBeInstanceOf(ValidationError);
    expect(objectionRepo.save).not.toHaveBeenCalled();
    expect(decisionRepo.save).not.toHaveBeenCalled();
    expect(eventBus.publish).not.toHaveBeenCalled();
  });

  it('rejects a full proposal ID from another decision', async () => {
    const {
      handler,
      command,
      active,
      proposal,
      cryptoService,
      decisionRepo,
      objectionRepo,
      eventBus,
    } = setup();
    const other = expectOk(
      DecisionSimulation.create({
        topic: 'Road design',
        createdAt: proposal.timestamp,
        cryptoService,
      })
    );
    expect(other.id).not.toBe(active.id);
    decisionRepo.getActive.mockResolvedValueOnce(ok(other));

    expect(
      expectErr(await handler.handle({ ...command, proposalRef: proposal.id }))
    ).toBeInstanceOf(NotFoundError);
    expect(objectionRepo.save).not.toHaveBeenCalled();
    expect(decisionRepo.save).not.toHaveBeenCalled();
    expect(eventBus.publish).not.toHaveBeenCalled();
  });

  it('returns a record conflict without a save of the decision or an event', async () => {
    const { handler, command, objectionRepo, decisionRepo, eventBus } = setup();
    const failure = new ConflictError('Objection exists');
    objectionRepo.save.mockResolvedValueOnce(err(failure));

    expect(expectErr(await handler.handle(command))).toBe(failure);
    expect(decisionRepo.save).not.toHaveBeenCalled();
    expect(eventBus.publish).not.toHaveBeenCalled();
  });

  it('returns the aggregate save error and leaves the stored objection unlisted', async () => {
    const { handler, command, active, objectionRepo, decisionRepo, eventBus } =
      setup();
    const failure = new StorageError('Cannot save decision', 'save');
    const records = new Map<ObjectionId, Objection>();
    objectionRepo.save.mockImplementationOnce(async (record) => {
      records.set(record.id, record);
      return ok(record.id);
    });
    decisionRepo.save.mockResolvedValueOnce(err(failure));

    expect(expectErr(await handler.handle(command))).toBe(failure);
    expect(records.size).toBe(1);
    expect(active.objections).toEqual([]);
    expect(eventBus.publish).not.toHaveBeenCalled();
  });

  it('keeps the saved objection and returns success if publication fails', async () => {
    const { handler, command, decisionRepo, eventBus, logger } = setup();
    eventBus.publish.mockRejectedValueOnce(new Error('Bus unavailable'));

    const { simulationId, objectionId } = expectOk(
      await handler.handle(command)
    );

    expect(decisionRepo.save).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        objections: [expect.objectContaining({ objectionId })],
      })
    );
    expect(logger.warn).toHaveBeenCalledExactlyOnceWith(
      'Could not publish decision event',
      {
        eventType: 'DecisionObjectionRaised',
        aggregateId: simulationId,
      }
    );
  });
});
