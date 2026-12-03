import type { ICryptoService } from '../../src/core/services/ICryptoService';
import { SimulationIdGenerator } from '../../src/core/value-objects/SimulationId';
import { ArgumentIdGenerator } from '../../src/simulations/debate';
import { expectOk } from './result-assertions';

// Return the fixture text in place of a hash so the tests use stable labels.
function fixtureCrypto(text: string): ICryptoService {
  return {
    hash: () => text,
    randomBytes: (size) => new Uint8Array(size),
  };
}

export function fixtureArgumentId(text: string) {
  return ArgumentIdGenerator.fromContent(text, fixtureCrypto(text));
}

export function fixtureSimulationId(text: string) {
  return expectOk(
    SimulationIdGenerator.fromTopicAndTimestamp(text, '', fixtureCrypto(text))
  );
}
