import { describe, expect, it } from 'vitest';
import { SubmitProposalHandler } from '../../../../../src/application/handlers/decision';
import { SimulationTypeFactory } from '../../../../../src/core/simulation/SimulationType';
import { SimulationIdGenerator } from '../../../../../src/core/value-objects/SimulationId';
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
  DecisionRelationshipBuilder,
  DecisionStatus,
  type Proposal,
  type ProposalId,
  ProposalValidator,
} from '../../../../../src/simulations/decision';
import {
  createDecisionRecordRepositoryFake,
  createDecisionWriteHandlerFakes,
  DECISION_TEST_TIME,
} from '../../../../helpers/decision-handler-fakes';
import { expectErr, expectOk } from '../../../../helpers/result-assertions';

function setup() {
  const fakes = createDecisionWriteHandlerFakes(1);
  const proposalRepo = createDecisionRecordRepositoryFake<
    ProposalId,
    Proposal
  >();
  const handler = new SubmitProposalHandler(
    fakes.agentRepo,
    fakes.decisionRepo,
    proposalRepo,
    new ProposalValidator(new DecisionRelationshipBuilder()),
    fakes.cryptoService,
    fakes.timestampService,
    fakes.eventBus,
    fakes.logger
  );
  const command = {
    agentId: fakes.agent.id,
    title: '  Plant trees  ',
    textContent: '  Use native trees.  ',
    category: '  Habitat  ',
  };
  return { ...fakes, handler, command, proposalRepo };
}

describe('SubmitProposalHandler', () => {
  it('records the proposal and participant before it publishes IDs', async () => {
    const { handler, command, decision, decisionRepo, proposalRepo, eventBus } =
      setup();

    const result = expectOk(await handler.handle(command));
    const { proposalId } = result;

    expect(result).toEqual({
      simulationId: decision.id,
      proposalId,
      title: 'Plant trees',
      status: DecisionStatus.EVALUATING,
    });
    expect(proposalRepo.save).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        id: proposalId,
        simulationId: decision.id,
        agentId: command.agentId,
        title: 'Plant trees',
        textContent: 'Use native trees.',
        category: 'Habitat',
      })
    );
    expect(decisionRepo.save).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        proposalIds: [proposalId],
        participantIds: [command.agentId],
        status: DecisionStatus.EVALUATING,
      })
    );
    expect(decision.proposalIds).toEqual([]);
    expect(proposalRepo.save).toHaveBeenCalledBefore(decisionRepo.save);
    expect(decisionRepo.save).toHaveBeenCalledBefore(eventBus.publish);
    expect(eventBus.publish).toHaveBeenCalledExactlyOnceWith({
      eventId: `${proposalId}:DecisionProposalSubmitted`,
      eventType: 'DecisionProposalSubmitted',
      aggregateId: decision.id,
      timestamp: DECISION_TEST_TIME,
      data: { proposalId, agentId: command.agentId },
    });
  });

  it('returns the agent error before it checks the active decision', async () => {
    const { handler, command, agentRepo, decisionRepo, proposalRepo } = setup();
    const failure = new NotFoundError('Agent', command.agentId);
    agentRepo.findById.mockResolvedValueOnce(err(failure));

    expect(expectErr(await handler.handle(command))).toBe(failure);
    expect(decisionRepo.getActive).not.toHaveBeenCalled();
    expect(proposalRepo.save).not.toHaveBeenCalled();
  });

  it('rejects an active debate before it reads proposal titles', async () => {
    const { handler, command, decisionRepo, proposalRepo } = setup();
    const failure = new SimulationTypeMismatchError(
      SimulationTypeFactory.DECISION,
      SimulationTypeFactory.DEBATE
    );
    decisionRepo.getActive.mockResolvedValueOnce(err(failure));

    expect(expectErr(await handler.handle(command))).toBe(failure);
    expect(proposalRepo.findByIds).not.toHaveBeenCalled();
    expect(proposalRepo.save).not.toHaveBeenCalled();
  });

  it('rejects proposals in voting before it reads proposal titles', async () => {
    const { handler, command, decision, decisionRepo, proposal, proposalRepo } =
      setup();
    const evaluating = expectOk(
      decision.recordProposal(proposal('Build a path'))
    );
    decisionRepo.getActive.mockResolvedValueOnce(
      ok(expectOk(evaluating.transitionToVoting()))
    );

    expect(expectErr(await handler.handle(command))).toBeInstanceOf(
      BusinessRuleError
    );
    expect(proposalRepo.findByIds).not.toHaveBeenCalled();
    expect(proposalRepo.save).not.toHaveBeenCalled();
  });

  it('checks for duplicate titles with one bulk read of only the active proposal IDs', async () => {
    const { handler, command, decision, decisionRepo, proposal, proposalRepo } =
      setup();
    const records = Array.from({ length: 33 }, (_, index) =>
      proposal(`Option ${index}`)
    );
    const active = records.reduce(
      (state, record) => expectOk(state.recordProposal(record)),
      decision
    );
    decisionRepo.getActive.mockResolvedValueOnce(ok(active));
    proposalRepo.findByIds.mockResolvedValueOnce(
      ok(new Map(records.map((record) => [record.id, record])))
    );

    const error = expectErr(
      await handler.handle({ ...command, title: '  OPTION  32  ' })
    );

    expect(error).toBeInstanceOf(ValidationError);
    expect(error).toHaveProperty('field', 'title');
    expect(proposalRepo.findByIds).toHaveBeenCalledExactlyOnceWith(
      active.proposalIds
    );
    expect(proposalRepo.findById).not.toHaveBeenCalled();
    expect(proposalRepo.save).not.toHaveBeenCalled();
  });

  it('does not add a proposal when an active title cannot be read', async () => {
    const { handler, command, decision, decisionRepo, proposal, proposalRepo } =
      setup();
    const active = expectOk(decision.recordProposal(proposal('Build a path')));
    decisionRepo.getActive.mockResolvedValueOnce(ok(active));

    expect(expectErr(await handler.handle(command))).toBeInstanceOf(
      StorageError
    );
    expect(proposalRepo.save).not.toHaveBeenCalled();
    expect(decisionRepo.save).not.toHaveBeenCalled();
  });

  it('does not add a proposal if a listed title belongs to another decision', async () => {
    const { handler, command, decision, decisionRepo, proposal, proposalRepo } =
      setup();
    const record = proposal('Build a path');
    const otherId = expectOk(SimulationIdGenerator.fromHash('a'.repeat(64)));
    const active = expectOk(decision.recordProposal(record));
    decisionRepo.getActive.mockResolvedValue(ok(active));
    proposalRepo.findByIds.mockResolvedValue(
      ok(new Map([[record.id, { ...record, simulationId: otherId }]]))
    );

    const result = await handler.handle(command);
    expect(expectErr(result)).toBeInstanceOf(StorageError);
    expect(proposalRepo.save).not.toHaveBeenCalled();
    expect(decisionRepo.save).not.toHaveBeenCalled();
  });

  it('returns a title read error without a save or event', async () => {
    const fakes = setup();
    const { handler, command, decisionRepo, proposalRepo, eventBus } = fakes;
    const { decision, proposal } = fakes;
    const active = expectOk(decision.recordProposal(proposal('Build a path')));
    decisionRepo.getActive.mockResolvedValueOnce(ok(active));
    const failure = new StorageError('Cannot read titles', 'findByIds');
    proposalRepo.findByIds.mockResolvedValueOnce(err(failure));

    expect(expectErr(await handler.handle(command))).toBe(failure);
    expect(proposalRepo.save).not.toHaveBeenCalled();
    expect(decisionRepo.save).not.toHaveBeenCalled();
    expect(eventBus.publish).not.toHaveBeenCalled();
  });

  it('keeps the stored proposal unlisted if the aggregate save fails', async () => {
    const { handler, command, proposalRepo, decision, decisionRepo, eventBus } =
      setup();
    const failure = new StorageError('Cannot save decision', 'save');
    decisionRepo.save.mockResolvedValueOnce(err(failure));

    expect(expectErr(await handler.handle(command))).toBe(failure);
    expect(proposalRepo.save).toHaveBeenCalledOnce();
    expect(decision.proposalIds).toEqual([]);
    expect(eventBus.publish).not.toHaveBeenCalled();
  });

  it('does not save the aggregate or publish when the exclusive save returns a conflict', async () => {
    const { handler, command, proposalRepo, decisionRepo, eventBus } = setup();
    const failure = new ConflictError('Proposal exists');
    proposalRepo.save.mockResolvedValueOnce(err(failure));

    expect(expectErr(await handler.handle(command))).toBe(failure);
    expect(decisionRepo.save).not.toHaveBeenCalled();
    expect(eventBus.publish).not.toHaveBeenCalled();
  });

  it('keeps the saved proposal and returns success if publication fails', async () => {
    const { handler, command, decision, decisionRepo, eventBus, logger } =
      setup();
    eventBus.publish.mockRejectedValueOnce(new Error('Bus unavailable'));
    const { proposalId } = expectOk(await handler.handle(command));
    expect(decisionRepo.save).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ proposalIds: [proposalId] })
    );
    expect(logger.warn).toHaveBeenCalledExactlyOnceWith(
      'Could not publish decision event',
      { eventType: 'DecisionProposalSubmitted', aggregateId: decision.id }
    );
  });
});
