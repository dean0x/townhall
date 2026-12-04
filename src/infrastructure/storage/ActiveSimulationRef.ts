import { mkdir, readFile, unlink, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import {
  type SimulationId,
  SimulationIdGenerator,
} from '../../core/value-objects/SimulationId';
import { NotFoundError, StorageError } from '../../shared/errors';
import { err, ok, type Result } from '../../shared/result';
import { hasErrorCode } from './NodeSystemError';

function headPath(basePath: string): string {
  return join(basePath, 'refs', 'HEAD');
}

export const ActiveSimulationRef = Object.freeze({
  async read(
    basePath: string
  ): Promise<Result<SimulationId, NotFoundError | StorageError>> {
    try {
      const contents = await readFile(headPath(basePath), 'utf8');
      return SimulationIdGenerator.fromHash(contents.trim()).mapErr(
        (error) => new StorageError(`Invalid HEAD: ${error.message}`, 'read')
      );
    } catch (error) {
      if (hasErrorCode(error, 'ENOENT')) {
        return err(new NotFoundError('Active Simulation', 'HEAD'));
      }
      return err(
        new StorageError(
          `Failed to read active simulation: ${error instanceof Error ? error.message : 'Unknown error'}`,
          'read'
        )
      );
    }
  },

  async write(
    basePath: string,
    id: SimulationId,
    action: 'set' | 'switch'
  ): Promise<Result<void, StorageError>> {
    try {
      const path = headPath(basePath);
      await mkdir(dirname(path), { recursive: true });
      await writeFile(path, id, 'utf8');
      return ok(undefined);
    } catch (error) {
      return err(
        new StorageError(
          `Failed to ${action} active simulation: ${error instanceof Error ? error.message : 'Unknown error'}`,
          'write'
        )
      );
    }
  },

  async clear(basePath: string): Promise<Result<void, StorageError>> {
    try {
      await unlink(headPath(basePath));
      return ok(undefined);
    } catch (error) {
      if (hasErrorCode(error, 'ENOENT')) {
        return ok(undefined);
      }
      return err(
        new StorageError(
          `Failed to clear active simulation: ${error instanceof Error ? error.message : 'Unknown error'}`,
          'write'
        )
      );
    }
  },
});
