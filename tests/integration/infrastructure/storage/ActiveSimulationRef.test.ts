import * as fs from 'node:fs/promises';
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
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SimulationIdGenerator } from '../../../../src/core/value-objects/SimulationId';
import { ActiveSimulationRef } from '../../../../src/infrastructure/storage/ActiveSimulationRef';
import { FileSimulationRepository } from '../../../../src/infrastructure/storage/FileSimulationRepository';
import { ObjectStorage } from '../../../../src/infrastructure/storage/ObjectStorage';
import { NotFoundError, StorageError } from '../../../../src/shared/errors';
import { expectErr, expectOk } from '../../../helpers/result-assertions';

vi.mock(import('node:fs/promises'), { spy: true });

const actualFs = await vi.importActual<typeof fs>('node:fs/promises');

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
    vi.restoreAllMocks();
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

  it.each<'set' | 'switch'>(['set', 'switch'])(
    'reports a possible reference change if the final check fails after %s',
    async (action) => {
      const id = expectOk(SimulationIdGenerator.fromHash('b'.repeat(64)));
      vi.mocked(fs.rename).mockImplementationOnce(async (from, to) => {
        await actualFs.rename(from, to);
        vi.mocked(fs.realpath).mockRejectedValueOnce(new Error('Check failed'));
      });

      const error = expectErr(
        await ActiveSimulationRef.write(basePath, id, action)
      );

      expect(error).toMatchObject({
        operation: 'write',
        message:
          'The refs directory changed. The active reference may have changed.',
      });
      expect(expectOk(await ActiveSimulationRef.read(basePath))).toBe(id);
      expect(await readdir(join(basePath, 'refs'))).toEqual(['HEAD']);
    }
  );

  it('leaves HEAD on B when the file adapter clears A', async () => {
    const a = expectOk(SimulationIdGenerator.fromHash('a'.repeat(64)));
    const b = expectOk(SimulationIdGenerator.fromHash('b'.repeat(64)));
    expectOk(await ActiveSimulationRef.write(basePath, b, 'set'));

    expectOk(await repository.clearActive(a));
    expect(expectOk(await ActiveSimulationRef.read(basePath))).toBe(b);
  });

  it.each([false, true])(
    'keeps a newer active reference during a clear (second update: %s)',
    async (secondUpdate) => {
      const a = expectOk(SimulationIdGenerator.fromHash('a'.repeat(64)));
      const b = expectOk(SimulationIdGenerator.fromHash('b'.repeat(64)));
      const c = expectOk(SimulationIdGenerator.fromHash('c'.repeat(64)));
      expectOk(await ActiveSimulationRef.write(basePath, a, 'set'));
      vi.mocked(fs.open).mockImplementationOnce(async (...args) => {
        const file = await actualFs.open(...args);
        const close = file.close.bind(file);
        vi.spyOn(file, 'close').mockImplementationOnce(async () => {
          await close();
          expectOk(await ActiveSimulationRef.write(basePath, b, 'switch'));
          if (!secondUpdate) return;
          vi.mocked(fs.rename).mockImplementationOnce(async (from, to) => {
            await actualFs.rename(from, to);
            expectOk(await ActiveSimulationRef.write(basePath, c, 'switch'));
          });
        });
        return file;
      });

      expectOk(await repository.clearActive(a));

      expect(await ActiveSimulationRef.read(basePath)).toMatchObject({
        value: secondUpdate ? c : b,
      });
      expect(await readdir(join(basePath, 'refs'))).toEqual(['HEAD']);
    }
  );

  it.each<'read' | 'write' | 'clear'>(['read', 'write', 'clear'])(
    'returns a storage error if the refs folder changes during %s',
    async (operation) => {
      const a = expectOk(SimulationIdGenerator.fromHash('a'.repeat(64)));
      const b = expectOk(SimulationIdGenerator.fromHash('b'.repeat(64)));
      const refs = join(basePath, 'refs');
      expectOk(await ActiveSimulationRef.write(basePath, a, 'set'));
      vi.mocked(fs.open).mockImplementationOnce(async (...args) => {
        await actualFs.rename(refs, join(basePath, 'previous'));
        await mkdir(refs);
        await writeFile(join(refs, 'HEAD'), a);
        return actualFs.open(...args);
      });
      const access = {
        read: () => ActiveSimulationRef.read(basePath),
        write: () => ActiveSimulationRef.write(basePath, b, 'switch'),
        clear: () => ActiveSimulationRef.clear(basePath, a),
      };

      expect(await access[operation]()).toMatchObject({
        error: expect.any(StorageError),
      });
      expect(await readFile(join(refs, 'HEAD'), 'utf8')).toBe(a);
    }
  );

  it('returns a storage error if the active reference changes during a read', async () => {
    const a = expectOk(SimulationIdGenerator.fromHash('a'.repeat(64)));
    const b = expectOk(SimulationIdGenerator.fromHash('b'.repeat(64)));
    expectOk(await ActiveSimulationRef.write(basePath, a, 'set'));
    vi.mocked(fs.open).mockImplementationOnce(async (...args) => {
      const file = await actualFs.open(...args);
      expectOk(await ActiveSimulationRef.write(basePath, b, 'switch'));
      return file;
    });

    expect(expectErr(await ActiveSimulationRef.read(basePath))).toBeInstanceOf(
      StorageError
    );
    expect(expectOk(await ActiveSimulationRef.read(basePath))).toBe(b);
  });

  it('keeps HEAD if clear cannot read the moved reference', async () => {
    const id = expectOk(SimulationIdGenerator.fromHash('a'.repeat(64)));
    expectOk(await ActiveSimulationRef.write(basePath, id, 'set'));
    vi.mocked(fs.open)
      .mockImplementationOnce(actualFs.open)
      .mockRejectedValueOnce(new Error('Read failed'));

    expect(expectErr(await repository.clearActive(id))).toBeInstanceOf(
      StorageError
    );
    expect(expectOk(await ActiveSimulationRef.read(basePath))).toBe(id);
    expect(await readdir(join(basePath, 'refs'))).toEqual(['HEAD']);
  });

  it('restores HEAD when the refs folder check fails during clear', async () => {
    const id = expectOk(SimulationIdGenerator.fromHash('a'.repeat(64)));
    const refs = join(basePath, 'refs');
    expectOk(await ActiveSimulationRef.write(basePath, id, 'set'));
    vi.mocked(fs.rename).mockImplementationOnce(async (from, to) => {
      await actualFs.rename(from, to);
      vi.mocked(fs.realpath).mockRejectedValueOnce(new Error('Check failed'));
    });

    const error = expectErr(await ActiveSimulationRef.clear(basePath, id));

    expect(error).toBeInstanceOf(StorageError);
    expect(error.message).toBe('The refs directory changed');
    expect(await readdir(refs)).toEqual(['HEAD']);
    expect(await readFile(join(refs, 'HEAD'), 'utf8')).toBe(id);
  });

  it.each([false, true])(
    'names the claim if restore fails (earlier folder check fails: %s)',
    async (checkFails) => {
      const id = expectOk(SimulationIdGenerator.fromHash('a'.repeat(64)));
      const refs = join(basePath, 'refs');
      expectOk(await ActiveSimulationRef.write(basePath, id, 'set'));
      if (checkFails) {
        vi.mocked(fs.rename).mockImplementationOnce(async (from, to) => {
          await actualFs.rename(from, to);
          vi.mocked(fs.realpath).mockRejectedValueOnce(new Error());
        });
      } else {
        vi.mocked(fs.unlink).mockRejectedValueOnce(new Error('Removal failed'));
      }
      vi.mocked(fs.link).mockImplementationOnce(async () => {
        vi.mocked(fs.realpath).mockRejectedValueOnce(
          new Error('Final check failed')
        );
        throw Object.assign(new Error('Restore not permitted'), {
          code: 'EPERM',
        });
      });

      const error = expectErr(await ActiveSimulationRef.clear(basePath, id));
      const files = await readdir(refs);

      expect(files).toEqual([expect.stringMatching(/^HEAD-[\da-f-]{36}$/)]);
      expect(
        expectErr(await ActiveSimulationRef.read(basePath))
      ).toBeInstanceOf(NotFoundError);
      expect(error).toBeInstanceOf(StorageError);
      expect(error.message).toContain('The refs directory changed');
      expect(error.message).toContain(
        `Failed to restore HEAD from ${files[0]}: Restore not permitted`
      );
      if (!checkFails) expect(error.message).toContain('Removal failed');
    }
  );

  it.each([false, true])(
    'keeps HEAD if claim removal fails (subsequent folder check fails: %s)',
    async (checkFails) => {
      const id = expectOk(SimulationIdGenerator.fromHash('a'.repeat(64)));
      expectOk(await ActiveSimulationRef.write(basePath, id, 'set'));
      vi.mocked(fs.unlink).mockImplementationOnce(async () => {
        if (checkFails) {
          vi.mocked(fs.realpath).mockRejectedValueOnce(new Error());
        }
        throw Object.assign(new Error('Removal failed'), { code: 'EACCES' });
      });

      const error = expectErr(await ActiveSimulationRef.clear(basePath, id));

      expect(error).toBeInstanceOf(StorageError);
      expect(expectOk(await ActiveSimulationRef.read(basePath))).toBe(id);
      expect(await readdir(join(basePath, 'refs'))).toEqual(['HEAD']);
      expect(error.message).toContain('Removal failed');
      if (checkFails)
        expect(error.message).toContain('The refs directory changed');
    }
  );

  it('returns NotFound when HEAD does not exist', async () => {
    expect(expectErr(await repository.getActive())).toBeInstanceOf(
      NotFoundError
    );
    expect(expectOk(await repository.hasActive())).toBe(false);
  });
});
