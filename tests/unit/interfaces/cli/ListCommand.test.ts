import { afterEach, describe, expect, it, vi } from 'vitest';
import { TimestampGenerator } from '../../../../src/core/value-objects/Timestamp';
import { ListCommand } from '../../../../src/interfaces/cli/commands/ListCommand';
import {
  NotFoundError,
  SimulationTypeMismatchError,
  StorageError,
} from '../../../../src/shared/errors';
import { err, ok } from '../../../../src/shared/result';
import { DebateSimulation } from '../../../../src/simulations/debate';
import type { IDebateRepository } from '../../../../src/simulations/debate/repositories';
import { MockCryptoService } from '../../../helpers/MockCryptoService';
import { expectOk } from '../../../helpers/result-assertions';

describe('ListCommand', () => {
  afterEach(() => vi.restoreAllMocks());

  it.each([
    {
      state: 'a decision is active',
      error: new SimulationTypeMismatchError('debate', 'decision'),
      warning: 'Warning: Active simulation is a decision. Run checkout.',
    },
    {
      state: 'HEAD cannot be read',
      error: new StorageError('Cannot read HEAD\nRead failed', 'read'),
      warning: 'Warning: Cannot read HEAD\\u000aRead failed',
    },
    {
      state: 'HEAD is absent',
      error: new NotFoundError('Active Simulation', 'HEAD'),
      warning: undefined,
    },
  ])(
    'lists debates without a marker when $state',
    async ({ error, warning }) => {
      const debate = expectOk(
        DebateSimulation.create({
          topic: 'Choose a park design',
          createdAt: expectOk(
            TimestampGenerator.fromString('2024-01-15T10:00:00.000Z')
          ),
          cryptoService: new MockCryptoService(),
        })
      );
      const simulationRepo: IDebateRepository = {
        save: vi.fn(),
        findById: vi.fn(),
        getActive: vi.fn().mockResolvedValue(err(error)),
        setActive: vi.fn(),
        switchActive: vi.fn(),
        hasActive: vi.fn(),
        clearActive: vi.fn(),
        listAll: vi.fn().mockResolvedValue(ok([debate])),
        exists: vi.fn(),
        delete: vi.fn(),
      };
      const consoleError = vi
        .spyOn(console, 'error')
        .mockImplementation(() => {});
      const consoleLog = vi.spyOn(console, 'log').mockImplementation(() => {});
      const consoleWarn = vi
        .spyOn(console, 'warn')
        .mockImplementation(() => {});
      const logger = {
        info: vi.fn(),
        error: vi.fn(),
        warn: vi.fn(),
        debug: vi.fn(),
        child: () => logger,
      };
      const command = new ListCommand(simulationRepo, {
        logger,
        exitOnError: false,
      }).build();

      await command.parseAsync([], { from: 'user' });

      const lines = consoleLog.mock.calls.map(([line]) => String(line));
      expect(lines.some((line) => line.includes(debate.id))).toBe(true);
      expect(lines.some((line) => line.startsWith('*'))).toBe(false);
      expect(consoleError).not.toHaveBeenCalled();
      expect(consoleWarn.mock.calls).toEqual(warning ? [[warning]] : []);
    }
  );
});
