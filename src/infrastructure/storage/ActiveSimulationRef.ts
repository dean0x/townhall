import { randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import { lstat, mkdir, open, rename, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import {
  type SimulationId,
  SimulationIdGenerator,
} from '../../core/value-objects/SimulationId';
import { NotFoundError, StorageError } from '../../shared/errors';
import { err, ok, type Result } from '../../shared/result';
import { hasErrorCode } from './NodeSystemError';

// Allow whitespace around the 64-byte hash. Bound the read even if the file changes.
const MAX_HEAD_BYTES = 1024;

function parseHeadId(
  hash: string,
  operation: 'read' | 'write'
): Result<SimulationId, StorageError> {
  const id = SimulationIdGenerator.fromHash(hash);
  if (id.isErr() || id.value !== id.value.toLowerCase()) {
    return err(
      new StorageError(
        'Invalid HEAD: expected a lowercase SHA-256 ID',
        operation
      )
    );
  }
  return ok(id.value);
}

async function headPath(basePath: string, operation: 'read' | 'write') {
  const refs = join(basePath, 'refs');
  if (!(await lstat(refs)).isDirectory()) {
    return err(new StorageError('Expected a refs directory', operation));
  }
  return ok(join(refs, 'HEAD'));
}

export const ActiveSimulationRef = Object.freeze({
  async read(
    basePath: string
  ): Promise<Result<SimulationId, NotFoundError | StorageError>> {
    try {
      const path = await headPath(basePath, 'read');
      if (path.isErr()) return err(path.error);
      const file = await open(
        path.value,
        constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK
      );
      try {
        const info = await file.stat();
        if (!info.isFile() || info.size > MAX_HEAD_BYTES) {
          return err(new StorageError('Invalid HEAD file', 'read'));
        }
        const { buffer, bytesRead } = await file.read({
          buffer: Buffer.alloc(MAX_HEAD_BYTES + 1),
        });
        if (bytesRead !== info.size) {
          return err(new StorageError('Incomplete HEAD read', 'read'));
        }
        return parseHeadId(
          buffer.toString('utf8', 0, bytesRead).trim(),
          'read'
        );
      } finally {
        await file.close();
      }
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
    const parsedId = parseHeadId(id, 'write');
    if (parsedId.isErr()) return err(parsedId.error);

    try {
      const refs = join(basePath, 'refs');
      await mkdir(refs, { recursive: true });
      const path = await headPath(basePath, 'write');
      if (path.isErr()) return err(path.error);
      const next = join(refs, `HEAD-${randomUUID()}`);
      const file = await open(next, 'wx', 0o600);
      try {
        try {
          await file.writeFile(parsedId.value, 'utf8');
        } finally {
          await file.close();
        }
        await rename(next, path.value);
      } catch (error) {
        await unlink(next);
        throw error;
      }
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

  async clear(
    basePath: string,
    expectedId: SimulationId
  ): Promise<Result<void, StorageError>> {
    const current = await ActiveSimulationRef.read(basePath);
    if (current.isErr()) {
      return current.error instanceof NotFoundError
        ? ok(undefined)
        : err(current.error);
    }
    if (current.value !== expectedId) return ok(undefined);

    try {
      const path = await headPath(basePath, 'write');
      if (path.isErr()) return path;
      await unlink(path.value);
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
