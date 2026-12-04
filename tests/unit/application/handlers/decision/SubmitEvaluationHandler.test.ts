import { describe, expect, it } from 'vitest';
import { SubmitEvaluationHandler } from '../../../../../src/application/handlers/decision';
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
  type Evaluation,
  type EvaluationId,
  EvaluationSentiment,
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
  const evaluationRepo = createDecisionRecordRepositoryFake<
    EvaluationId,
    Evaluation
  >();
  const handler = new SubmitEvaluationHandler(
    fakes.agentRepo,
    fakes.decisionRepo,
    evaluationRepo,
    fakes.cryptoService,
    fakes.timestampService,
    fakes.eventBus,
    fakes.logger
  );
  const command = {
    agentId: fakes.agent.id,
    proposalRef: proposal.id.slice(0, 7),
    sentiment: EvaluationSentiment.SUPPORTIVE,
    textContent: '  This provides shade.  ',
  };
  return { ...fakes, active, command, evaluationRepo, handler, proposal };
}

describe('SubmitEvaluationHandler', () => {
  it('records an evaluation of the active proposal by its unique prefix, then publishes IDs', async () => {
    const {
      handler,
      command,
      active,
      proposal,
      evaluationRepo,
      decisionRepo,
      eventBus,
    } = setup();

    const result = expectOk(await handler.handle(command));
    const { evaluationId } = result;

    expect(result).toEqual({ simulationId: active.id, evaluationId });
    expect(evaluationRepo.save).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        id: evaluationId,
        targetProposalId: proposal.id,
        agentId: command.agentId,
        sentiment: command.sentiment,
        textContent: 'This provides shade.',
      })
    );
    expect(decisionRepo.save).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ evaluationIds: [evaluationId] })
    );
    expect(active.evaluationIds).toEqual([]);
    expect(evaluationRepo.save).toHaveBeenCalledBefore(decisionRepo.save);
    expect(decisionRepo.save).toHaveBeenCalledBefore(eventBus.publish);
    expect(eventBus.publish).toHaveBeenCalledExactlyOnceWith({
      eventId: `${evaluationId}:DecisionEvaluationSubmitted`,
      eventType: 'DecisionEvaluationSubmitted',
      aggregateId: active.id,
      timestamp: DECISION_TEST_TIME,
      data: { evaluationId, agentId: command.agentId },
    });
  });

  it('returns the agent error before it checks the active decision', async () => {
    const {
      handler,
      command,
      agentRepo,
      decisionRepo,
      evaluationRepo,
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
    expect(evaluationRepo.save).not.toHaveBeenCalled();
  });

  it('returns the type mismatch for an active debate', async () => {
    const { handler, command, decisionRepo, evaluationRepo } = setup();
    const failure = new SimulationTypeMismatchError(
      SimulationTypeFactory.DECISION,
      SimulationTypeFactory.DEBATE
    );
    decisionRepo.getActive.mockResolvedValueOnce(err(failure));

    expect(expectErr(await handler.handle(command))).toBe(failure);
    expect(evaluationRepo.save).not.toHaveBeenCalled();
  });

  it('rejects evaluations in voting before it resolves the proposal reference', async () => {
    const { handler, command, active, decisionRepo, evaluationRepo } = setup();
    decisionRepo.getActive.mockResolvedValueOnce(
      ok(expectOk(active.transitionToVoting()))
    );

    expect(
      expectErr(await handler.handle({ ...command, proposalRef: '' }))
    ).toBeInstanceOf(BusinessRuleError);
    expect(evaluationRepo.save).not.toHaveBeenCalled();
  });

  it.each([
    { proposalRef: '123456' },
    { proposalRef: '123456g' },
    { textContent: ' ' },
  ])('rejects invalid evaluation fields %j', async (fields) => {
    const { handler, command, evaluationRepo, decisionRepo, eventBus } =
      setup();

    expect(
      expectErr(await handler.handle({ ...command, ...fields }))
    ).toBeInstanceOf(ValidationError);
    expect(evaluationRepo.save).not.toHaveBeenCalled();
    expect(decisionRepo.save).not.toHaveBeenCalled();
    expect(eventBus.publish).not.toHaveBeenCalled();
  });

  it('rejects even a full proposal ID when the active aggregate does not list it', async () => {
    const {
      handler,
      command,
      decision,
      decisionRepo,
      evaluationRepo,
      proposal,
    } = setup();
    decisionRepo.getActive.mockResolvedValueOnce(ok(decision));

    expect(
      expectErr(await handler.handle({ ...command, proposalRef: proposal.id }))
    ).toBeInstanceOf(NotFoundError);
    expect(evaluationRepo.save).not.toHaveBeenCalled();
  });

  it('returns a record conflict without a save of the decision or an event', async () => {
    const { handler, command, evaluationRepo, decisionRepo, eventBus } =
      setup();
    const failure = new ConflictError('Evaluation exists');
    evaluationRepo.save.mockResolvedValueOnce(err(failure));

    expect(expectErr(await handler.handle(command))).toBe(failure);
    expect(decisionRepo.save).not.toHaveBeenCalled();
    expect(eventBus.publish).not.toHaveBeenCalled();
  });

  it('returns the aggregate save error and leaves the stored evaluation unlisted', async () => {
    const { handler, command, active, evaluationRepo, decisionRepo, eventBus } =
      setup();
    const failure = new StorageError('Cannot save decision', 'save');
    const records = new Map<EvaluationId, Evaluation>();
    evaluationRepo.save.mockImplementationOnce(async (record) => {
      records.set(record.id, record);
      return ok(record.id);
    });
    decisionRepo.save.mockResolvedValueOnce(err(failure));

    expect(expectErr(await handler.handle(command))).toBe(failure);
    expect(records.size).toBe(1);
    expect(active.evaluationIds).toEqual([]);
    expect(eventBus.publish).not.toHaveBeenCalled();
  });

  it('keeps the evaluation and returns success if publication fails', async () => {
    const { handler, command, active, decisionRepo, eventBus, logger } =
      setup();
    eventBus.publish.mockRejectedValueOnce(new Error('Bus unavailable'));

    const { evaluationId } = expectOk(await handler.handle(command));

    expect(decisionRepo.save).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ evaluationIds: [evaluationId] })
    );
    expect(logger.warn).toHaveBeenCalledExactlyOnceWith(
      'Could not publish decision event',
      {
        eventType: 'DecisionEvaluationSubmitted',
        aggregateId: active.id,
      }
    );
  });
});
