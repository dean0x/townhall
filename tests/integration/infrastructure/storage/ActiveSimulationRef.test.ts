import {
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { SimulationIdGenerator } from '../../../../src/core/value-objects/SimulationId';
import { ActiveSimulationRef } from '../../../../src/infrastructure/storage/ActiveSimulationRef';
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

  it.each(['z', 'A'])('rejects HEAD text made of %s', async (character) => {
    const refsDir = join(basePath, 'refs');
    await mkdir(refsDir);
    await writeFile(join(refsDir, 'HEAD'), character.repeat(64));

    expect(expectErr(await ActiveSimulationRef.read(basePath))).toBeInstanceOf(
      StorageError
    );
  });

  it.each(['bad', 'A'.repeat(64)])(
    'leaves HEAD unchanged when a write rejects ID %s',
    async (hash) => {
      const current = expectOk(SimulationIdGenerator.fromHash('b'.repeat(64)));
      const invalid = expectOk(
        SimulationIdGenerator.fromTopicAndTimestamp(
          'Test topic',
          '2024-01-15',
          {
            hash: () => hash,
            randomBytes: (size) => new Uint8Array(size),
          }
        )
      );
      expectOk(await ActiveSimulationRef.write(basePath, current, 'set'));

      const result = await ActiveSimulationRef.write(
        basePath,
        invalid,
        'switch'
      );

      expect(await readFile(join(basePath, 'refs', 'HEAD'), 'utf8')).toBe(
        current
      );
      expect(expectErr(result)).toMatchObject({ operation: 'write' });
    }
  );

  it('returns a read error when the refs path is not a directory', async () => {
    await writeFile(join(basePath, 'refs'), 'not a directory');

    expect(expectErr(await repository.getActive())).toBeInstanceOf(
      StorageError
    );
  });

  it('accepts a line ending but rejects an oversized HEAD', async () => {
    const refs = join(basePath, 'refs');
    const head = join(refs, 'HEAD');
    const hash = 'a'.repeat(64);
    await mkdir(refs);
    await writeFile(head, `${hash}\r\n`);
    expect(expectOk(await ActiveSimulationRef.read(basePath))).toBe(hash);
    await writeFile(head, `${hash}${' '.repeat(1024)}`);
    expect(expectErr(await repository.hasActive())).toBeInstanceOf(
      StorageError
    );
  });

  it.skipIf(process.platform === 'win32')(
    'rejects a linked refs directory',
    async () => {
      const dir = join(basePath, 'other');
      const hash = expectOk(SimulationIdGenerator.fromHash('b'.repeat(64)));
      await mkdir(dir);
      await writeFile(join(dir, 'HEAD'), hash);
      await symlink(dir, join(basePath, 'refs'));
      expect(
        expectErr(await ActiveSimulationRef.read(basePath))
      ).toBeInstanceOf(StorageError);
      expect(
        expectErr(await ActiveSimulationRef.write(basePath, hash, 'switch'))
      ).toBeInstanceOf(StorageError);
      expect(expectErr(await repository.clearActive(hash))).toBeInstanceOf(
        StorageError
      );
      expect(await readFile(join(dir, 'HEAD'), 'utf8')).toBe(hash);
    }
  );

  it('keeps the reference and removes the temporary file if a switch fails', async () => {
    const refs = join(basePath, 'refs');
    await mkdir(join(refs, 'HEAD'), { recursive: true });
    const hash = expectOk(SimulationIdGenerator.fromHash('b'.repeat(64)));
    expect(
      expectErr(await ActiveSimulationRef.write(basePath, hash, 'switch'))
    ).toBeInstanceOf(StorageError);
    expect(await readdir(refs)).toEqual(['HEAD']);
    expect(expectErr(await repository.clearActive(hash))).toBeInstanceOf(
      StorageError
    );
  });

  it('leaves HEAD on B when the file adapter clears A', async () => {
    const a = expectOk(SimulationIdGenerator.fromHash('a'.repeat(64)));
    const b = expectOk(SimulationIdGenerator.fromHash('b'.repeat(64)));
    expectOk(await ActiveSimulationRef.write(basePath, b, 'set'));

    expectOk(await repository.clearActive(a));
    expect(expectOk(await ActiveSimulationRef.read(basePath))).toBe(b);
  });

  it('returns NotFound when HEAD does not exist', async () => {
    expect(expectErr(await repository.getActive())).toBeInstanceOf(
      NotFoundError
    );
    expect(expectOk(await repository.hasActive())).toBe(false);
  });
});
