import { describe, expect, it } from 'vitest';
import { SimulationIdGenerator } from '../../../../src/core/value-objects/SimulationId';
import { ValidationError } from '../../../../src/shared/errors';
import { MockCryptoService } from '../../../helpers/MockCryptoService';
import { expectErr, expectOk } from '../../../helpers/result-assertions';

const topic = 'Olympic park';
const timestamp = '2026-12-03T18:29:00.000Z';
const crypto = new MockCryptoService();

describe('SimulationIdGenerator', () => {
  it('keeps the legacy hash for a debate', () => {
    const result = SimulationIdGenerator.fromTopicAndTimestamp(
      topic,
      timestamp,
      crypto
    );

    expect(expectOk(result)).toBe(
      '16f0aff464d90fe0c615ef5171ea893daffa152682b9c850360051b6e1dceb76'
    );
  });

  it('includes the type in the SHA-256 input for the same topic and timestamp', () => {
    const decision = SimulationIdGenerator.fromTypedTopicAndTimestamp(
      'decision',
      topic,
      timestamp,
      crypto
    );
    const debate = SimulationIdGenerator.fromTypedTopicAndTimestamp(
      'debate',
      topic,
      timestamp,
      crypto
    );

    expect(expectOk(decision)).toBe(
      '961506e7ee17003114dcc67f3582557b40c2991505ecf73c89ccbca9ea242f76'
    );
    expect(expectOk(debate)).toBe(
      'f7f9843099dc771cecd19806376a9a5fac9d73445baa96fbc5aefb27cfffbc7e'
    );
  });

  it('uses lowercase for new typed IDs and preserves the case of parsed IDs', () => {
    const hash = 'AB'.repeat(32);
    const generated = SimulationIdGenerator.fromTypedTopicAndTimestamp(
      'decision',
      topic,
      timestamp,
      { hash: () => hash }
    );

    expect(expectOk(generated)).toBe(hash.toLowerCase());
    expect(expectOk(SimulationIdGenerator.fromHash(hash))).toBe(hash);
  });

  it('rejects a non-string hash without coercion', () => {
    const result = SimulationIdGenerator.fromHash(['ab'.repeat(32)]);

    expect(expectErr(result)).toBeInstanceOf(ValidationError);
  });

  it('returns a validation error if the hash service fails', () => {
    const result = SimulationIdGenerator.fromTypedTopicAndTimestamp(
      'decision',
      topic,
      timestamp,
      {
        hash() {
          throw new Error('Hash service failed');
        },
      }
    );

    expect(expectErr(result)).toBeInstanceOf(ValidationError);
  });

  it('returns a validation error if the hash service returns an invalid hash', () => {
    const result = SimulationIdGenerator.fromTypedTopicAndTimestamp(
      'decision',
      topic,
      timestamp,
      { hash: () => 'not a hash' }
    );

    expect(expectErr(result)).toBeInstanceOf(ValidationError);
  });
});
