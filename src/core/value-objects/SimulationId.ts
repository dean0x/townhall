/**
 * SimulationId value object
 * Unique identifier for simulations with content addressing.
 *
 * ARCHITECTURE: Core value object with injected crypto dependency
 * Pattern: Service injection into static factory method
 * Rationale: Core layer must remain framework-agnostic and testable
 */

import { canonicalJson } from '../../shared/canonicalJson';
import { ValidationError } from '../../shared/errors';
import { err, ok, type Result, tryCatch } from '../../shared/result';
import type { Brand } from '../../shared/types';
import type { ICryptoService } from '../services/ICryptoService';
import type { SimulationTypeName } from '../simulation/SimulationType';

export type SimulationId = Brand<string, 'SimulationId'>;

function hashContent(
  content: () => string,
  cryptoService: Pick<ICryptoService, 'hash'>
): Result<string, ValidationError> {
  return tryCatch(
    () => cryptoService.hash(content(), 'sha256'),
    () =>
      new ValidationError(
        'Failed to generate simulation ID hash',
        'simulationId'
      )
  );
}

function parseHash(
  hash: unknown,
  format: 'preserve' | 'lowercase'
): Result<SimulationId, ValidationError> {
  if (typeof hash !== 'string' || !/^[a-f0-9]{64}$/i.test(hash)) {
    return err(
      new ValidationError('Invalid SHA-256 hash format', 'simulationId')
    );
  }
  const id = format === 'lowercase' ? hash.toLowerCase() : hash;
  return ok(id as SimulationId);
}

export const SimulationIdGenerator = Object.freeze({
  fromTopicAndTimestamp(
    topic: string,
    timestamp: string,
    cryptoService: ICryptoService
  ): Result<SimulationId, ValidationError> {
    return hashContent(() => `${topic}:${timestamp}`, cryptoService).map(
      (hash) => hash as SimulationId
    );
  },

  /**
   * Hash the canonical JSON array [type, topic, timestamp].
   * Return a lowercase ID for storage.
   */
  fromTypedTopicAndTimestamp(
    type: SimulationTypeName,
    topic: string,
    timestamp: string,
    cryptoService: Pick<ICryptoService, 'hash'>
  ): Result<SimulationId, ValidationError> {
    return canonicalJson([type, topic, timestamp])
      .mapErr((error) => new ValidationError(error.message, 'simulationId'))
      .andThen((content) => hashContent(() => content, cryptoService))
      .andThen((hash) => parseHash(hash, 'lowercase'));
  },

  fromHash(hash: unknown): Result<SimulationId, ValidationError> {
    return parseHash(hash, 'preserve');
  },

  getShortHash(id: SimulationId, length: number = 7): string {
    return id.slice(0, length);
  },
});
