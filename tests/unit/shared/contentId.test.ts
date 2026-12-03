import { describe, expect, it } from 'vitest';
import { createContentIdFactory } from '../../../src/shared/contentId';
import {
  ConflictError,
  InternalError,
  NotFoundError,
  ValidationError,
} from '../../../src/shared/errors';
import { err, ok } from '../../../src/shared/result';
import { callWithUncheckedArgs } from '../../helpers/call-with-unchecked-args';
import { MockCryptoService } from '../../helpers/MockCryptoService';
import { expectErr, expectOk } from '../../helpers/result-assertions';

const ids = createContentIdFactory('TestId');
const validHash = 'a'.repeat(64);
const validPrefix = 'a'.repeat(7);

function fromHashError() {
  return err(new ValidationError('Invalid SHA-256 hash format for TestId'));
}

describe('createContentIdFactory', () => {
  it('returns a frozen factory', () => {
    expect(Object.isFrozen(ids)).toBe(true);
  });

  it('returns the unchanged 64-character lowercase hash', () => {
    expect(ids.fromHash(validHash)).toEqual(ok(validHash));
  });

  it.each([
    ['uppercase hash', validHash.toUpperCase()],
    ['short hash', validHash.slice(1)],
    ['long hash', `${validHash}0`],
    ['non-hex hash', 'g'.repeat(64)],
    ['hash with trailing newline', `${validHash}\n`],
    ['hash in an array', [validHash]],
  ])('rejects a %s', (_description, hash) => {
    expect(ids.fromHash(hash)).toEqual(fromHashError());
  });

  it('returns the SHA-256 of the canonical content as a valid ID', () => {
    const hash =
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad';

    expect(ids.fromContent('abc', new MockCryptoService())).toEqual(
      ids.fromHash(hash)
    );
  });

  it('rejects invalid output from the crypto service', () => {
    const crypto = { hash: () => 'not a hash' };

    expect(ids.fromContent('abc', crypto)).toEqual(fromHashError());
  });

  it('preserves the cause when the crypto service fails', () => {
    const cause = new Error('Digest unavailable');
    const result = ids.fromContent('abc', {
      hash: () => {
        throw cause;
      },
    });

    const error = expectErr(result);
    expect(error).toBeInstanceOf(InternalError);
    expect(error.message).toBe('Could not compute content hash for TestId');
    expect(error.cause).toBe(cause);
  });

  it('returns the first seven characters', () => {
    expect(ids.getShortHash(expectOk(ids.fromHash(validHash)))).toBe(
      validPrefix
    );
  });

  it('expands the display prefix back to its unique ID', () => {
    const id = expectOk(ids.fromHash(validHash));
    const prefix = ids.getShortHash(id);

    expect(ids.expandShortHash(prefix, [id])).toEqual(ok(id));
  });

  it('returns a resolvable prefix even if a caller supplies a length of zero', () => {
    const id = expectOk(ids.fromHash(validHash));
    const prefix = callWithUncheckedArgs(ids.getShortHash, ids, [id, 0]);

    expect(ids.expandShortHash(prefix, [id])).toEqual(ok(id));
  });

  it.each([validPrefix, validHash])(
    'returns the only match for %s',
    (prefix) => {
      const id = expectOk(ids.fromHash(validHash));
      const otherId = expectOk(ids.fromHash('b'.repeat(64)));

      expect(ids.expandShortHash(prefix, [id, otherId])).toEqual(ok(id));
    }
  );

  it.each([
    ['empty prefix', ''],
    ['short prefix', 'a'.repeat(6)],
    ['long prefix', `${validHash}0`],
    ['uppercase prefix', validPrefix.toUpperCase()],
    ['non-hex prefix', 'g'.repeat(7)],
    ['prefix in an array', [validPrefix]],
  ])('rejects an invalid prefix: %s', (_description, prefix) => {
    const id = expectOk(ids.fromHash(validHash));

    expect(ids.expandShortHash(prefix, [id])).toEqual(
      err(new ValidationError('Invalid short hash format for TestId'))
    );
  });

  it('returns a not-found error when a valid prefix matches no ID', () => {
    const id = expectOk(ids.fromHash('b'.repeat(64)));

    expect(ids.expandShortHash(validPrefix, [id])).toEqual(
      err(new NotFoundError('TestId', validPrefix))
    );
  });

  it('returns a conflict error when a valid prefix matches two IDs', () => {
    const first = expectOk(ids.fromHash(validHash));
    const second = expectOk(ids.fromHash(validPrefix.padEnd(64, 'b')));

    expect(ids.expandShortHash(validPrefix, [first, second])).toEqual(
      err(new ConflictError(`Ambiguous TestId prefix '${validPrefix}'`))
    );
  });
});
