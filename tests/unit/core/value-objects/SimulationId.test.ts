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

  it('gives a debate with a type prefix and a decision different IDs', () => {
    const debate = SimulationIdGenerator.fromTopicAndTimestamp(
      'decision:X',
      timestamp,
      crypto
    );
    const decision = SimulationIdGenerator.fromTypedTopicAndTimestamp(
      'decision',
      'X',
      timestamp,
      crypto
    );

    expect(expectOk(decision)).not.toBe(expectOk(debate));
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
      '9cd775b25d68c54d597c97434f5389439e6dc3b00f32c6a2cf01c1a793c31811'
    );
    expect(expectOk(debate)).toBe(
      '80ac89cacaeb9329ec658da5aca07e519539d7190d41d569aa80058eb1e6a077'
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

  it('returns a simulation ID validation error if the input exceeds the JSON size limit', () => {
    const result = SimulationIdGenerator.fromTypedTopicAndTimestamp(
      'decision',
      'x'.repeat(65_537),
      timestamp,
      crypto
    );

    const error = expectErr(result);
    expect(error).toBeInstanceOf(ValidationError);
    expect(error.field).toBe('simulationId');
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
