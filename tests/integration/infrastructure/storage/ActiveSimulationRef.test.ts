import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { FileSimulationRepository } from '../../../../src/infrastructure/storage/FileSimulationRepository';
import { ObjectStorage } from '../../../../src/infrastructure/storage/ObjectStorage';
import { NotFoundError, StorageError } from '../../../../src/shared/errors';
import { expectErr, expectOk } from '../../../helpers/result-assertions';

describe('Active simulation reference', () => {
  let basePath: string;
  let repository: FileSimulationRepository;

  beforeEach(async () => {
    basePath = await mkdtemp(join(tmpdir(), 'townhall-active-ref-'));
    repository = new FileSimulationRepository(
      new ObjectStorage(basePath),
      basePath
    );
  });

  afterEach(async () => {
    await rm(basePath, { recursive: true, force: true });
  });

  it('returns a read error for non-hex HEAD text', async () => {
    const refsDir = join(basePath, 'refs');
    await mkdir(refsDir);
    await writeFile(join(refsDir, 'HEAD'), 'z'.repeat(64));

    expect(expectErr(await repository.getActive())).toBeInstanceOf(
      StorageError
    );
  });

  it('returns a read error when the refs path is not a directory', async () => {
    await writeFile(join(basePath, 'refs'), 'not a directory');

    expect(expectErr(await repository.getActive())).toBeInstanceOf(
      StorageError
    );
  });

  it('returns NotFound when HEAD does not exist', async () => {
    expect(expectErr(await repository.getActive())).toBeInstanceOf(
      NotFoundError
    );
    expect(expectOk(await repository.hasActive())).toBe(false);
  });
});
