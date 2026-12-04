import { describe, expect, it } from 'vitest';
import * as simulation from '../../../../src/core/simulation';
import { ValidationError } from '../../../../src/shared/errors';
import { expectErr, expectOk } from '../../../helpers/result-assertions';

function factory() {
  expect(simulation.ActionIdFactory).toBeDefined();
  return simulation.ActionIdFactory;
}

describe('ActionIdFactory.fromHash', () => {
  it('accepts a full lowercase SHA-256 hash', () => {
    const hash = 'a'.repeat(64);

    expect(expectOk(factory().fromHash(hash))).toBe(hash);
  });

  it.each(['a'.repeat(63), 'A'.repeat(64)])('rejects %s', (hash) => {
    expect(expectErr(factory().fromHash(hash))).toBeInstanceOf(ValidationError);
  });
});
