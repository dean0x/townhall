import { describe, expect, it } from 'vitest';
import { ValidationError } from '../../../../../src/shared/errors';
import { err, ok } from '../../../../../src/shared/result';
import { EvaluationIdGenerator } from '../../../../../src/simulations/decision/value-objects/EvaluationId';
import { MockCryptoService } from '../../../../helpers/MockCryptoService';
import { expectOk } from '../../../../helpers/result-assertions';

const hash = 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad';

describe('EvaluationIdGenerator', () => {
  it('returns a content ID that fromHash accepts', () => {
    const id = expectOk(EvaluationIdGenerator.fromHash(hash));
    const result = EvaluationIdGenerator.fromContent(
      'abc',
      new MockCryptoService()
    );

    expect(result).toEqual(ok(id));
  });

  it('rejects an uppercase hash with the EvaluationId label', () => {
    const result = EvaluationIdGenerator.fromHash(hash.toUpperCase());

    expect(result).toEqual(
      err(new ValidationError('Invalid SHA-256 hash format for EvaluationId'))
    );
  });

  it('expands a short hash to the matching EvaluationId', () => {
    const id = expectOk(EvaluationIdGenerator.fromHash(hash));
    const otherId = expectOk(EvaluationIdGenerator.fromHash('0'.repeat(64)));
    const prefix = EvaluationIdGenerator.getShortHash(id);

    expect(
      EvaluationIdGenerator.expandShortHash(prefix, [id, otherId])
    ).toEqual(ok(id));
  });
});
