import { afterEach, describe, expect, it, vi } from 'vitest';
import type { GetDecisionResult } from '../../../../src/application/handlers/decision/GetDecisionHandler';
import type { SimulationSummary } from '../../../../src/core/simulation/ISimulation';
import { SimulationTypeFactory } from '../../../../src/core/simulation/SimulationType';
import { SimulationIdGenerator } from '../../../../src/core/value-objects/SimulationId';
import { TimestampGenerator } from '../../../../src/core/value-objects/Timestamp';
import { StatusCommand } from '../../../../src/interfaces/cli/commands/StatusCommand';
import { NotFoundError, StorageError } from '../../../../src/shared/errors';
import { err, ok } from '../../../../src/shared/result';
import { DecisionStatus } from '../../../../src/simulations/decision';
import { createDecisionHandlerFakes } from '../../../helpers/decision-handler-fakes';
import { expectOk } from '../../../helpers/result-assertions';

const id = expectOk(SimulationIdGenerator.fromHash('a'.repeat(64)));
const createdAt = expectOk(
  TimestampGenerator.fromString('2026-12-04T12:00:00.000Z')
);
const summary: SimulationSummary = {
  id,
  type: SimulationTypeFactory.DECISION,
  topic: 'Park design',
  status: DecisionStatus.EVALUATING,
  createdAt,
  participantCount: 4,
};

function setup() {
  const { logger } = createDecisionHandlerFakes();
  const getActive = vi.fn().mockResolvedValue(ok(summary));
  const catalog = { getActiveSummary: getActive };
  const bus = { execute: vi.fn() };
  const findById = vi.fn();
  const command = new StatusCommand(catalog, { findById }, bus, {
    logger,
    exitOnError: false,
  }).build();
  const output = vi.spyOn(console, 'log').mockImplementation(() => {});
  const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
  return { command, getActive, findById, bus, output, errors };
}

afterEach(() => vi.restoreAllMocks());

describe('StatusCommand', () => {
  it('shows the decision fields from the query on separate lines', async () => {
    const { command, bus, output } = setup();
    const result: GetDecisionResult = {
      simulationId: id,
      topic: 'Park​\ndesign',
      createdAt,
      status: DecisionStatus.EVALUATING,
      phase: 'objection_resolution',
      participantCount: 4,
      proposalCount: 3,
      evaluationCount: 2,
      openBlockingObjectionCount: 2,
      ballotCount: 1,
      winningProposalId: null,
    };
    bus.execute.mockResolvedValue(ok(result));

    await command.parseAsync([], { from: 'user' });

    expect(output.mock.calls.flat()).toEqual(
      expect.arrayContaining([
        '  Topic: Park\\u200b\\u000adesign',
        '  Status: evaluating',
        '  Phase: objection_resolution',
        '  Proposals: 3',
        '  Open blocking objections: 2',
        '  Votes: 1 ballots of 4 participants',
      ])
    );
  });

  it('shows a stored debate topic on one line', async () => {
    const { command, getActive, findById, output } = setup();
    const debate = {
      ...summary,
      type: SimulationTypeFactory.DEBATE,
      status: 'active',
      topic: 'Park\n design',
    };
    getActive.mockResolvedValue(ok(debate));
    findById.mockResolvedValue(
      ok({ ...debate, participantIds: [], getArgumentCount: () => 0 })
    );

    await command.parseAsync([], { from: 'user' });

    expect(output).toHaveBeenCalledWith('  Topic: Park\\u000a\\u2028design');
  });

  it('shows a decision hint when the active simulation is absent', async () => {
    const { command, getActive, output, errors } = setup();
    getActive.mockResolvedValue(err(new NotFoundError('Simulation', 'active')));

    await command.parseAsync([], { from: 'user' });

    expect(output).toHaveBeenCalledWith('No simulation checked out.');
    expect(output).toHaveBeenCalledWith('  townhall simulate decision <topic>');
    expect(errors).not.toHaveBeenCalled();
  });

  it('shows the active lookup error on one line', async () => {
    const { command, getActive, output, errors } = setup();
    getActive.mockResolvedValue(
      err(new StorageError('Cannot read​ HEAD\nNext\u0085line', 'read'))
    );

    await command.parseAsync([], { from: 'user' });

    expect(errors).toHaveBeenCalledWith(
      '❌ Storage error: Cannot read\\u200b HEAD\\u000aNext\\u0085line'
    );
    expect(output).not.toHaveBeenCalled();
  });

  it('rejects an extra option', async () => {
    const { command, getActive, errors } = setup();
    command.setOptionValue('extra', true);
    await command.parseAsync([], { from: 'user' });
    expect(getActive).not.toHaveBeenCalled();
    expect(errors).toHaveBeenCalledWith(
      expect.stringContaining('Invalid input:')
    );
  });
});
