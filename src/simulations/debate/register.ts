import type { SimulationTypeRegistry } from '../../core/simulation/SimulationTypeRegistry';
import type { ConflictError } from '../../shared/errors';
import type { Result } from '../../shared/result';
import { DebateTypeInfo } from './DebateConfig';

export function registerDebateSimulationType(
  registry: SimulationTypeRegistry
): Result<void, ConflictError> {
  return registry.register(DebateTypeInfo);
}
