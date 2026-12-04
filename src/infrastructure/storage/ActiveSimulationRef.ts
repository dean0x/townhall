import { randomUUID } from 'node:crypto';
import { type BigIntStats, constants } from 'node:fs';
import {
  link,
  lstat,
  mkdir,
  open,
  realpath,
  rename,
  unlink,
} from 'node:fs/promises';
import { basename, join } from 'node:path';
import {
  type SimulationId,
  SimulationIdGenerator,
} from '../../core/value-objects/SimulationId';
import { NotFoundError, StorageError } from '../../shared/errors';
import { err, ok, type Result, tryCatchAsync } from '../../shared/result';
import { hasErrorCode } from './NodeSystemError';

// Allow whitespace around the 64-byte hash. Bound the read even if the file changes.
const MAX_HEAD_BYTES = 1024;

type RefOperation = 'read' | 'write';
type RefAction = 'read' | 'set' | 'switch' | 'clear';
type CheckRefs = () => Promise<Result<void, StorageError>>;

function parseHeadId(
  hash: string,
  operation: RefOperation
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

function errorDetail(error: unknown): string {
  return error instanceof Error ? error.message : 'Unknown error';
}

function storageFailure(action: RefAction, error: unknown): StorageError {
  return new StorageError(
    `Failed to ${action} active simulation: ${errorDetail(error)}`,
    action === 'read' ? 'read' : 'write'
  );
}

function mergeErrors(a: StorageError, b: StorageError): StorageError {
  return new StorageError(`${a.message}. ${b.message}`, a.operation);
}

function sameFile(first: BigIntStats, second: BigIntStats): boolean {
  return first.dev === second.dev && first.ino === second.ino;
}

async function allowMissing<T>(task: Promise<T>): Promise<T | undefined> {
  try {
    return await task;
  } catch (error) {
    if (hasErrorCode(error, 'ENOENT')) return undefined;
    throw error;
  }
}

async function withRefs<T>(
  basePath: string,
  action: RefAction,
  access: (refs: string, check: CheckRefs) => Promise<Result<T, StorageError>>
): Promise<Result<T | undefined, StorageError>> {
  const operation = action === 'read' ? 'read' : 'write';
  const create = action === 'set' || action === 'switch';
  const refs = join(basePath, 'refs');

  try {
    if (create) await mkdir(refs, { recursive: true });
    const initial = await allowMissing(lstat(refs, { bigint: true }));
    if (!initial && !create) return ok(undefined);
    if (!initial?.isDirectory()) {
      return err(new StorageError('Expected a refs directory', operation));
    }
    const canonical = await realpath(refs);
    if (canonical !== join(await realpath(basePath), 'refs')) {
      return err(new StorageError('Expected a refs directory', operation));
    }

    let checkFailed = false;
    const check: CheckRefs = async () => {
      const current = await lstat(refs, { bigint: true }).catch(
        () => undefined
      );
      if (
        current?.isDirectory() &&
        sameFile(initial, current) &&
        (await realpath(refs).catch(() => undefined)) === canonical
      ) {
        return ok(undefined);
      }
      checkFailed = true;
      return err(new StorageError('The refs directory changed', operation));
    };
    const result = await access(canonical, check).catch((error: unknown) =>
      err(storageFailure(action, error))
    );
    const earlierCheckFailed = checkFailed;
    const checked = await check();
    if (checked.isOk()) return result;
    if (action === 'clear' && result.isErr()) {
      return earlierCheckFailed
        ? result
        : err(mergeErrors(checked.error, result.error));
    }
    if (!create || result.isErr()) return err(checked.error);
    return err(
      new StorageError(
        `${checked.error.message}. The active reference may have changed.`,
        operation
      )
    );
  } catch (error) {
    return err(storageFailure(action, error));
  }
}

async function readHead(
  path: string,
  operation: RefOperation
): Promise<Result<SimulationId | undefined, StorageError>> {
  const file = await allowMissing(
    open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  );
  if (!file) return ok(undefined);
  try {
    const info = await file.stat({ bigint: true });
    if (!info.isFile() || info.size > MAX_HEAD_BYTES) {
      return err(new StorageError('Invalid HEAD file', operation));
    }
    const { buffer, bytesRead } = await file.read({
      buffer: Buffer.alloc(MAX_HEAD_BYTES + 1),
    });
    if (BigInt(bytesRead) !== info.size) {
      return err(new StorageError('Incomplete HEAD read', operation));
    }
    const current = await allowMissing(lstat(path, { bigint: true }));
    if (!current) return ok(undefined);
    if (!sameFile(info, current)) {
      return err(new StorageError('The active reference changed', operation));
    }
    return parseHeadId(buffer.toString('utf8', 0, bytesRead).trim(), operation);
  } finally {
    await file.close();
  }
}

async function restoreHead(
  claim: string,
  head: string
): Promise<Result<void, StorageError>> {
  try {
    await link(claim, head);
  } catch (error) {
    if (!hasErrorCode(error, 'EEXIST')) {
      return err(
        new StorageError(
          `Failed to restore HEAD from ${basename(claim)}: ${errorDetail(error)}`,
          'write'
        )
      );
    }
  }
  return tryCatchAsync(
    async () => {
      await allowMissing(unlink(claim));
    },
    (error) =>
      new StorageError(
        `Failed to remove claim ${basename(claim)}: ${errorDetail(error)}`,
        'write'
      )
  );
}

export const ActiveSimulationRef = Object.freeze({
  async read(
    basePath: string
  ): Promise<Result<SimulationId, NotFoundError | StorageError>> {
    const result = await withRefs(basePath, 'read', (refs) =>
      readHead(join(refs, 'HEAD'), 'read')
    );
    if (result.isErr()) return err(result.error);
    if (result.value === undefined) {
      return err(new NotFoundError('Active Simulation', 'HEAD'));
    }
    return ok(result.value);
  },

  async write(
    basePath: string,
    id: SimulationId,
    action: 'set' | 'switch'
  ): Promise<Result<void, StorageError>> {
    const parsedId = parseHeadId(id, 'write');
    if (parsedId.isErr()) return err(parsedId.error);

    return withRefs(basePath, action, async (refs, check) => {
      const next = join(refs, `HEAD-${randomUUID()}`);
      const file = await open(next, 'wx', 0o600);
      try {
        try {
          await file.writeFile(parsedId.value, 'utf8');
        } finally {
          await file.close();
        }
        const checked = await check();
        if (checked.isErr()) return checked;
        await rename(next, join(refs, 'HEAD'));
        return ok(undefined);
      } catch (error) {
        const checked = await check();
        if (checked.isErr()) return checked;
        await allowMissing(unlink(next));
        return err(storageFailure(action, error));
      }
    });
  },

  async clear(
    basePath: string,
    expectedId: SimulationId
  ): Promise<Result<void, StorageError>> {
    return withRefs(basePath, 'clear', async (refs, check) => {
      const head = join(refs, 'HEAD');
      const current = await readHead(head, 'write');
      if (current.isErr()) return err(current.error);
      if (current.value !== expectedId) return ok(undefined);

      const before = await check();
      if (before.isErr()) return before;
      // Check the file that the rename moved. A switch can follow the first read.
      const claim = join(refs, `HEAD-${randomUUID()}`);
      const moved = await allowMissing(rename(head, claim).then(() => true));
      if (!moved) return ok(undefined);

      const claimed = await readHead(claim, 'write').catch((error: unknown) =>
        err(storageFailure('clear', error))
      );
      let checked = await check();
      let result = claimed.map<void>(() => undefined);
      if (checked.isOk() && claimed.isOk() && claimed.value === expectedId) {
        try {
          await allowMissing(unlink(claim));
          return ok(undefined);
        } catch (error) {
          result = err(storageFailure('clear', error));
        }
        checked = await check();
      }
      if (checked.isErr()) {
        result = result.isOk()
          ? checked
          : err(mergeErrors(checked.error, result.error));
      }
      const restored = await restoreHead(claim, head);
      if (restored.isOk()) return result;
      return result.isOk()
        ? restored
        : err(mergeErrors(result.error, restored.error));
    });
  },
});
