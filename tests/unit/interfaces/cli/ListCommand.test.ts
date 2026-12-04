import { afterEach, describe, expect, it, vi } from 'vitest';
import { SimulationTypeFactory } from '../../../../src/core/simulation/SimulationType';
import { SimulationIdGenerator } from '../../../../src/core/value-objects/SimulationId';
import { TimestampGenerator } from '../../../../src/core/value-objects/Timestamp';
import { ListCommand } from '../../../../src/interfaces/cli/commands/ListCommand';
import { NotFoundError, StorageError } from '../../../../src/shared/errors';
import { err, ok } from '../../../../src/shared/result';
import { createDecisionHandlerFakes } from '../../../helpers/decision-handler-fakes';
import { expectOk } from '../../../helpers/result-assertions';

function setup() {
  const { logger } = createDecisionHandlerFakes();
  const catalog = {
    getActiveSummary: vi
      .fn()
      .mockResolvedValue(err(new NotFoundError('Simulation', 'active'))),
    listSummaries: vi.fn().mockResolvedValue(ok([])),
  };
  const command = new ListCommand(catalog, {
    logger,
    exitOnError: false,
  }).build();
  const output = vi.spyOn(console, 'log').mockImplementation(() => {});
  const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
  return { command, catalog, output, errors };
}

afterEach(() => vi.restoreAllMocks());

describe('ListCommand', () => {
  it('shows a decision hint when the catalog is empty', async () => {
    const { command, output } = setup();
    await command.parseAsync([], { from: 'user' });
    expect(output).toHaveBeenCalledWith('No simulations found.');
    expect(output).toHaveBeenCalledWith('  townhall simulate decision <topic>');
  });

  it('rejects an extra option', async () => {
    const { command, catalog, errors } = setup();
    command.setOptionValue('extra', true);
    await command.parseAsync([], { from: 'user' });
    expect(catalog.listSummaries).not.toHaveBeenCalled();
    expect(errors).toHaveBeenCalledWith(
      expect.stringContaining('Invalid input:')
    );
  });

  it('shows the topic and record error on separate lines', async () => {
    const { command, catalog, output, errors } = setup();
    const id = expectOk(SimulationIdGenerator.fromHash('b'.repeat(64)));
    catalog.listSummaries.mockResolvedValue(
      ok([
        {
          id: expectOk(SimulationIdGenerator.fromHash('a'.repeat(64))),
          type: SimulationTypeFactory.DECISION,
          topic: 'Park​\ndesign',
          status: 'voting',
          participantCount: 2,
          createdAt: expectOk(
            TimestampGenerator.fromString('2026-12-04T12:00:00.000Z')
          ),
        },
        {
          id,
          error: new StorageError('Cannot read​ record\nTry again', 'read'),
        },
      ])
    );

    await command.parseAsync([], { from: 'user' });

    expect(output).toHaveBeenCalledWith('   Topic: Park\\u200b\\u000adesign');
    expect(
      errors.mock.calls.filter(([line]) => String(line).includes(id))
    ).toEqual([[`❌ ${id}: Cannot read\\u200b record\\u000aTry again`]]);
  });
});
