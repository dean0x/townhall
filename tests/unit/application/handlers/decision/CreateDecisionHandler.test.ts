import { describe, expect, it } from 'vitest';
import { CreateDecisionHandler } from '../../../../../src/application/handlers/decision';
import {
  ConflictError,
  StorageError,
  ValidationError,
} from '../../../../../src/shared/errors';
import { err } from '../../../../../src/shared/result';
import {
  DEFAULT_DECISION_CONFIG,
  DecisionStatus,
} from '../../../../../src/simulations/decision';
import {
  createDecisionHandlerFakes,
  DECISION_TEST_TIME,
} from '../../../../helpers/decision-handler-fakes';
import { expectErr, expectOk } from '../../../../helpers/result-assertions';

const command = { topic: 'Park design' };

function setup() {
  const fakes = createDecisionHandlerFakes();
  const handler = new CreateDecisionHandler(
    fakes.decisionRepo,
    fakes.cryptoService,
    fakes.timestampService,
    fakes.eventBus,
    fakes.logger
  );
  return { handler, ...fakes };
}

describe('CreateDecisionHandler', () => {
  it('creates a decision exclusively with the default config and makes it active', async () => {
    const { handler, decisionRepo } = setup();

    const result = expectOk(await handler.handle(command));

    expect(result).toEqual({
      simulationId: expect.stringMatching(/^[a-f0-9]{64}$/),
      topic: command.topic,
      status: DecisionStatus.GATHERING_PROPOSALS,
      createdAt: DECISION_TEST_TIME,
    });
    expect(decisionRepo.create).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        id: result.simulationId,
        topic: result.topic,
        config: DEFAULT_DECISION_CONFIG,
      })
    );
    expect(decisionRepo.save).not.toHaveBeenCalled();
    expect(decisionRepo.switchActive).toHaveBeenCalledExactlyOnceWith(
      result.simulationId
    );
    expect(decisionRepo.create).toHaveBeenCalledBefore(
      decisionRepo.switchActive
    );
  });

  it('uses the supplied proposal minimum and keeps all other defaults', async () => {
    const { handler, decisionRepo } = setup();

    expectOk(await handler.handle({ ...command, minProposalsBeforeVoting: 3 }));

    expect(decisionRepo.create).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        config: { ...DEFAULT_DECISION_CONFIG, minProposalsBeforeVoting: 3 },
      })
    );
  });

  it.each([0, 1.5, 501])(
    'rejects a proposal minimum of %s',
    async (minimum) => {
      const { handler, decisionRepo, eventBus } = setup();

      const error = expectErr(
        await handler.handle({ ...command, minProposalsBeforeVoting: minimum })
      );

      expect(error).toBeInstanceOf(ValidationError);
      expect(error).toHaveProperty('field', 'minProposalsBeforeVoting');
      expect(decisionRepo.create).not.toHaveBeenCalled();
      expect(eventBus.publish).not.toHaveBeenCalled();
    }
  );

  it('rejects a blank topic before the repository call', async () => {
    const { handler, decisionRepo } = setup();

    const error = expectErr(await handler.handle({ topic: ' ' }));

    expect(error).toHaveProperty('field', 'topic');
    expect(decisionRepo.create).not.toHaveBeenCalled();
  });

  it('rejects other config keys', async () => {
    const { handler, decisionRepo } = setup();
    const unsupportedCommand = { ...command, maxProposals: 3 };

    const error = expectErr(await handler.handle(unsupportedCommand));

    expect(error).toHaveProperty('field', 'command');
    expect(decisionRepo.create).not.toHaveBeenCalled();
  });

  it('returns a validation error when it cannot read the command', async () => {
    const { handler, decisionRepo } = setup();
    const { proxy, revoke } = Proxy.revocable(command, {});
    revoke();

    expect(expectErr(await handler.handle(proxy))).toBeInstanceOf(
      ValidationError
    );
    expect(decisionRepo.create).not.toHaveBeenCalled();
  });

  it('rejects a proposal minimum from an accessor without reading it', async () => {
    const { handler, decisionRepo } = setup();
    let reads = 0;
    const unsupportedCommand = {
      ...command,
      get minProposalsBeforeVoting() {
        reads += 1;
        return 3;
      },
    };

    const error = expectErr(await handler.handle(unsupportedCommand));

    expect(error).toHaveProperty('field', 'minProposalsBeforeVoting');
    expect(reads).toBe(0);
    expect(decisionRepo.create).not.toHaveBeenCalled();
  });

  it.each([
    new ConflictError('Decision already exists'),
    new StorageError('Cannot create decision', 'create'),
  ])(
    'returns $code from create without deletion, activation or publication',
    async (failure) => {
      const { handler, decisionRepo, eventBus } = setup();
      decisionRepo.create.mockResolvedValueOnce(err(failure));

      const result = await handler.handle(command);

      expect(expectErr(result)).toBe(failure);
      expect(decisionRepo.delete).not.toHaveBeenCalled();
      expect(decisionRepo.switchActive).not.toHaveBeenCalled();
      expect(eventBus.publish).not.toHaveBeenCalled();
    }
  );

  it('returns the activation error without deletion or publication', async () => {
    const { handler, decisionRepo, eventBus } = setup();
    const failure = new StorageError(
      'Cannot set the active decision',
      'switchActive'
    );
    decisionRepo.switchActive.mockResolvedValueOnce(err(failure));

    const result = await handler.handle(command);

    expect(expectErr(result)).toBe(failure);
    expect(decisionRepo.create).toHaveBeenCalledOnce();
    expect(decisionRepo.delete).not.toHaveBeenCalled();
    expect(eventBus.publish).not.toHaveBeenCalled();
  });

  it('publishes an event with IDs only after the decision becomes active', async () => {
    const { handler, decisionRepo, eventBus } = setup();

    const { simulationId } = expectOk(await handler.handle(command));

    expect(decisionRepo.switchActive).toHaveBeenCalledBefore(eventBus.publish);
    expect(eventBus.publish).toHaveBeenCalledExactlyOnceWith({
      eventId: `${simulationId}:DecisionCreated`,
      timestamp: DECISION_TEST_TIME,
      eventType: 'DecisionCreated',
      aggregateId: simulationId,
      data: {},
    });
  });

  it.each([true, false])(
    'keeps the saved result after a publish failure (logger available: %s)',
    async (canLog) => {
      const { handler, decisionRepo, eventBus, logger } = setup();
      eventBus.publish.mockRejectedValueOnce(new Error('Bus unavailable'));
      if (!canLog)
        logger.warn.mockImplementationOnce(() => {
          throw new Error('Log unavailable');
        });

      const { simulationId } = expectOk(await handler.handle(command));

      expect(logger.warn).toHaveBeenCalledExactlyOnceWith(
        'Could not publish decision event',
        { eventType: 'DecisionCreated', aggregateId: simulationId }
      );
      expect(decisionRepo.delete).not.toHaveBeenCalled();
      expect(decisionRepo.clearActive).not.toHaveBeenCalled();
    }
  );
});
