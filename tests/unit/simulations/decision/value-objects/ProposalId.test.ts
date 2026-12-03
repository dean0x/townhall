import { describe, expect, it } from 'vitest';
import { ValidationError } from '../../../../../src/shared/errors';
import { err, ok } from '../../../../../src/shared/result';
import { ProposalIdGenerator } from '../../../../../src/simulations/decision/value-objects/ProposalId';
import { MockCryptoService } from '../../../../helpers/MockCryptoService';
import { expectOk } from '../../../../helpers/result-assertions';

const hash = 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad';

describe('ProposalIdGenerator', () => {
  it('returns a content ID that fromHash accepts', () => {
    const id = expectOk(ProposalIdGenerator.fromHash(hash));
    const result = ProposalIdGenerator.fromContent(
      'abc',
      new MockCryptoService()
    );

    expect(result).toEqual(ok(id));
  });

  it('rejects an uppercase hash with the ProposalId label', () => {
    const result = ProposalIdGenerator.fromHash(hash.toUpperCase());

    expect(result).toEqual(
      err(new ValidationError('Invalid SHA-256 hash format for ProposalId'))
    );
  });

  it('expands a short hash to the matching ProposalId', () => {
    const id = expectOk(ProposalIdGenerator.fromHash(hash));
    const otherId = expectOk(ProposalIdGenerator.fromHash('0'.repeat(64)));
    const prefix = ProposalIdGenerator.getShortHash(id);

    expect(ProposalIdGenerator.expandShortHash(prefix, [id, otherId])).toEqual(
      ok(id)
    );
  });
});
