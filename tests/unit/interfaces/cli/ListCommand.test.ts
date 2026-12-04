import { afterEach, describe, expect, it, vi } from 'vitest';
import { SimulationTypeFactory } from '../../../../src/core/simulation/SimulationType';
import { SimulationIdGenerator } from '../../../../src/core/value-objects/SimulationId';
import { TimestampGenerator } from '../../../../src/core/value-objects/Timestamp';
import { ListCommand } from '../../../../src/interfaces/cli/commands/ListCommand';
import { NotFoundError, StorageError } from '../../../../src/shared/errors';
import { err, ok } from '../../../../src/shared/result';
import { createDecisionHandlerFakes } from '../../../helpers/decision-handler-fakes';
import { expectOk } from '../../../helpers/result-assertions';

const debate = {
  id: expectOk(SimulationIdGenerator.fromHash('a'.repeat(64))),
  type: SimulationTypeFactory.DEBATE,
  topic: 'Park rules',
  status: 'active',
  actionCount: 3,
  participantCount: 2,
  createdAt: expectOk(
    TimestampGenerator.fromString('2026-12-04T12:00:00.000Z')
  ),
};

const decision = {
  id: expectOk(SimulationIdGenerator.fromHash('b'.repeat(64))),
  type: SimulationTypeFactory.DECISION,
  topic: 'Park design',
  status: 'voting',
  participantCount: 2,
  createdAt: expectOk(
    TimestampGenerator.fromString('2026-12-05T12:00:00.000Z')
  ),
};

function setup(exitOnError = false) {
  const { logger } = createDecisionHandlerFakes();
  const catalog = {
    getActiveSummary: vi
      .fn()
      .mockResolvedValue(err(new NotFoundError('Simulation', 'active'))),
    listSummaries: vi.fn().mockResolvedValue(ok([])),
  };
  const command = new ListCommand(catalog, {
    logger,
    exitOnError,
  }).build();
  const output = vi.spyOn(console, 'log').mockImplementation(() => {});
  const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
  const warnings = vi.spyOn(console, 'warn').mockImplementation(() => {});
  return { command, catalog, output, errors, warnings };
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

  it('shows one escaped warning and keeps the exit code if HEAD is unreadable', async () => {
    const { command, catalog, output, errors, warnings } = setup(true);
    catalog.listSummaries.mockResolvedValue(ok([debate]));
    catalog.getActiveSummary.mockResolvedValue(
      err(new StorageError('Cannot read HEAD\nRead failed', 'read'))
    );
    const savedExitCode = process.exitCode;
    process.exitCode = 0;
    try {
      await command.parseAsync([], { from: 'user' });

      expect(warnings.mock.calls).toEqual([
        ['Warning: Cannot read HEAD\\u000aRead failed'],
      ]);
      expect(output).toHaveBeenCalledWith(`  🟢 ${debate.id}`);
      expect(output.mock.calls.flat()).not.toEqual(
        expect.arrayContaining([expect.stringMatching(/^\*/)])
      );
      expect(errors).not.toHaveBeenCalled();
      expect(process.exitCode).toBe(0);
    } finally {
      process.exitCode = savedExitCode;
    }
  });

  it('prints the full debate listing without a mark or warning if HEAD is absent', async () => {
    const { command, catalog, output, warnings } = setup();
    catalog.listSummaries.mockResolvedValue(ok([debate]));

    await command.parseAsync([], { from: 'user' });

    expect(warnings).not.toHaveBeenCalled();
    expect(output.mock.calls).toEqual([
      ['Simulations:'],
      [''],
      [`  🟢 ${debate.id}`],
      ['   Topic: Park rules'],
      ['   Type: debate | Status: active | Arguments: 3 | Participants: 2'],
      [`   Created: ${new Date(debate.createdAt).toLocaleString()}`],
      [''],
    ]);
  });

  it('puts the newest simulation first and marks the active record', async () => {
    const { command, catalog, output } = setup();
    catalog.listSummaries.mockResolvedValue(ok([debate, decision]));
    catalog.getActiveSummary.mockResolvedValue(ok(debate));

    await command.parseAsync([], { from: 'user' });

    expect(output.mock.calls.flat()).toEqual([
      'Simulations:',
      '',
      `  ⚪ ${decision.id}`,
      '   Topic: Park design',
      '   Type: decision | Status: voting | Participants: 2',
      `   Created: ${new Date(decision.createdAt).toLocaleString()}`,
      '',
      `* 🟢 ${debate.id}`,
      '   Topic: Park rules',
      '   Type: debate | Status: active | Arguments: 3 | Participants: 2',
      `   Created: ${new Date(debate.createdAt).toLocaleString()}`,
      '',
      '* = checked out',
      '',
    ]);
  });

  it('shows the topic and record error on separate lines', async () => {
    const { command, catalog, output, errors } = setup();
    const id = expectOk(SimulationIdGenerator.fromHash('c'.repeat(64)));
    catalog.listSummaries.mockResolvedValue(
      ok([
        { ...decision, topic: 'Park​\ndesign' },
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
