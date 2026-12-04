import { afterEach, describe, expect, it, vi } from 'vitest';
import { StructuredLogger } from '../../../../src/infrastructure/logging/StructuredLogger';
import { StatusCommand } from '../../../../src/interfaces/cli/commands/StatusCommand';
import {
  SimulationTypeMismatchError,
  StorageError,
} from '../../../../src/shared/errors';
import { err } from '../../../../src/shared/result';
import { hasControlChars } from '../../../../src/shared/text';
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
    {
      error: new StorageError('Cannot read HEAD\nNext\u0085line', 'read'),
      output: '❌ Storage error: Cannot read HEAD\\u000aNext\\u0085line',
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
      vi.spyOn(console, 'info').mockImplementation(() => {});
      const command = new StatusCommand(simulationRepo, {
        logger: new StructuredLogger(),
        exitOnError: false,
      }).build();

      await command.parseAsync([], { from: 'user' });

      expect(
        consoleError.mock.calls.some(([line]) => hasControlChars(String(line)))
      ).toBe(false);
      expect(consoleError).toHaveBeenLastCalledWith(output);
      expect(consoleLog).not.toHaveBeenCalled();
    }
  );
});
