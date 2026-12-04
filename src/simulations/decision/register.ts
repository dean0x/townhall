import type { SimulationTypeRegistry } from '../../core/simulation/SimulationTypeRegistry';
import type { ConflictError } from '../../shared/errors';
import type { Result } from '../../shared/result';
import { DecisionTypeInfo } from './DecisionConfig';

export function registerDecisionSimulationType(
  registry: SimulationTypeRegistry
): Result<void, ConflictError> {
  return registry.register(DecisionTypeInfo);
}
