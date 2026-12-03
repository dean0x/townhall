import { describe, expect, it } from 'vitest';
import { ValidationError } from '../../../../../src/shared/errors';
import { err, ok } from '../../../../../src/shared/result';
import { ObjectionIdGenerator } from '../../../../../src/simulations/decision/value-objects/ObjectionId';
import { MockCryptoService } from '../../../../helpers/MockCryptoService';
import { expectOk } from '../../../../helpers/result-assertions';

const hash = 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad';

describe('ObjectionIdGenerator', () => {
  it('returns a content ID that fromHash accepts', () => {
    const id = expectOk(ObjectionIdGenerator.fromHash(hash));
    const result = ObjectionIdGenerator.fromContent(
      'abc',
      new MockCryptoService()
    );

    expect(result).toEqual(ok(id));
  });

  it('rejects an uppercase hash with the ObjectionId label', () => {
    const result = ObjectionIdGenerator.fromHash(hash.toUpperCase());

    expect(result).toEqual(
      err(new ValidationError('Invalid SHA-256 hash format for ObjectionId'))
    );
  });

  it('expands a short hash to the matching ObjectionId', () => {
    const id = expectOk(ObjectionIdGenerator.fromHash(hash));
    const otherId = expectOk(ObjectionIdGenerator.fromHash('0'.repeat(64)));
    const prefix = ObjectionIdGenerator.getShortHash(id);

    expect(ObjectionIdGenerator.expandShortHash(prefix, [id, otherId])).toEqual(
      ok(id)
    );
  });
});
