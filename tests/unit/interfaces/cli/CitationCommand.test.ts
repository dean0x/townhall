import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ICommandBus } from '../../../../src/application/handlers/CommandBus';
import type { IQueryBus } from '../../../../src/application/handlers/QueryBus';
import { CitationCommand } from '../../../../src/interfaces/cli/commands/CitationCommand';
import {
  NotFoundError,
  SimulationTypeMismatchError,
  StorageError,
} from '../../../../src/shared/errors';
import { err } from '../../../../src/shared/result';
import type { IDebateRepository } from '../../../../src/simulations/debate/repositories';

function setup() {
  const commandBus: ICommandBus = { execute: vi.fn() };
  const queryBus: IQueryBus = { execute: vi.fn() };
  const simulationRepo: IDebateRepository = {
    save: vi.fn(),
    findById: vi.fn(),
    getActive: vi.fn(),
    setActive: vi.fn(),
    switchActive: vi.fn(),
    hasActive: vi.fn(),
    clearActive: vi.fn(),
    listAll: vi.fn(),
    exists: vi.fn(),
    delete: vi.fn(),
  };
  const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
  const command = new CitationCommand(commandBus, queryBus, simulationRepo, {
    logger: { info: vi.fn(), error: vi.fn(), warn: vi.fn(), debug: vi.fn() },
    exitOnError: false,
  })
    .build()
    .exitOverride()
    .configureOutput({ writeErr: consoleError });

  return { command, commandBus, consoleError, simulationRepo };
}

describe('CitationCommand', () => {
  afterEach(() => vi.restoreAllMocks());

  describe.each(['--list', '--stats'])('%s', (flag) => {
    it.each([
      {
        error: new SimulationTypeMismatchError('debate', 'decision'),
        output: '❌ Error: Active simulation is a decision. Run checkout.',
      },
      {
        error: new StorageError('Cannot read HEAD', 'getActive'),
        output: '❌ Storage error: Cannot read HEAD',
      },
      {
        error: new NotFoundError('Simulation', 'active'),
        output:
          '❌ Invalid input: No active simulation. Use "townhall debate <topic>" first.',
      },
    ])('prints $output', async ({ error, output }) => {
      const { command, consoleError, simulationRepo } = setup();
      vi.mocked(simulationRepo.getActive).mockResolvedValue(err(error));

      await command.parseAsync([flag], { from: 'user' });

      expect(consoleError.mock.calls).toEqual([[output]]);
    });
  });

  it('prints the required type error when the option is absent', async () => {
    const { command, commandBus, consoleError } = setup();

    await command.parseAsync(['--source', 'Test Source'], { from: 'user' });

    expect(consoleError.mock.calls).toEqual([
      [
        '❌ Invalid input: --type is required (paper, report, book, website, study)',
      ],
    ]);
    expect(commandBus.execute).not.toHaveBeenCalled();
  });

  it('prints the choice error when the type option is empty', async () => {
    const { command, commandBus, consoleError } = setup();

    await expect(
      command.parseAsync(['--source', 'Test Source', '--type', ''], {
        from: 'user',
      })
    ).rejects.toMatchObject({ code: 'commander.invalidArgument' });

    expect(consoleError.mock.calls).toEqual([
      [
        "error: option '--type <type>' argument '' is invalid. Allowed choices are paper, report, book, website, study.\n",
      ],
    ]);
    expect(commandBus.execute).not.toHaveBeenCalled();
  });
});
