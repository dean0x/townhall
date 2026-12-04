import { afterEach, describe, expect, it, vi } from 'vitest';
import { StatusCommand } from '../../../../src/interfaces/cli/commands/StatusCommand';
import {
  SimulationTypeMismatchError,
  StorageError,
} from '../../../../src/shared/errors';
import { err } from '../../../../src/shared/result';
import type { IDebateRepository } from '../../../../src/simulations/debate/repositories';

describe('StatusCommand', () => {
  afterEach(() => vi.restoreAllMocks());

  it.each([
    {
      error: new SimulationTypeMismatchError('debate', 'decision'),
      output: '❌ Error: Active simulation is a decision. Run checkout.',
    },
    {
      error: new StorageError('Cannot read HEAD', 'getActive'),
      output: '❌ Storage error: Cannot read HEAD',
    },
  ])(
    'prints $output when the active simulation lookup fails',
    async ({ error, output }) => {
      const simulationRepo: IDebateRepository = {
        save: vi.fn(),
        findById: vi.fn(),
        getActive: vi.fn().mockResolvedValue(err(error)),
        setActive: vi.fn(),
        switchActive: vi.fn(),
        hasActive: vi.fn(),
        clearActive: vi.fn(),
        listAll: vi.fn(),
        exists: vi.fn(),
        delete: vi.fn(),
      };
      const consoleError = vi
        .spyOn(console, 'error')
        .mockImplementation(() => {});
      const consoleLog = vi.spyOn(console, 'log').mockImplementation(() => {});
      const command = new StatusCommand(simulationRepo, {
        logger: {
          info: vi.fn(),
          error: vi.fn(),
          warn: vi.fn(),
          debug: vi.fn(),
        },
        exitOnError: false,
      }).build();

      await command.parseAsync([], { from: 'user' });

      expect(consoleError).toHaveBeenCalledWith(output);
      expect(consoleLog).not.toHaveBeenCalled();
    }
  );
});
